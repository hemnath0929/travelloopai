from fastapi import FastAPI, HTTPException, Body, Depends, Header, Query
from dataclasses import dataclass
from uuid import UUID
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, model_validator
from typing import List, Optional
if __package__:
    from .planner import DayPlan, DatedDayPlan, SavedDayPlan, plan_day
    from .geo_provider import Geoapify, ProviderError, RouteRequest, MatrixRequest, Category
else:
    from planner import DayPlan, DatedDayPlan, SavedDayPlan, plan_day
    from geo_provider import Geoapify, ProviderError, RouteRequest, MatrixRequest, Category
from datetime import date
from decimal import Decimal
import os
from dotenv import load_dotenv
from supabase import create_client, Client
from google import genai
from google.genai import types as genai_types
import json

load_dotenv()

app = FastAPI(title="Traveloop API", description="AI-powered travel planning API")

# Same-origin production requests need no CORS. Local development is explicit.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in os.getenv(
        "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
    ).split(",") if origin.strip() and origin.strip() != "*"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)

@dataclass
class UserContext:
    user_id: str
    db: Client

def require_user(authorization: Optional[str] = Header(default=None)) -> UserContext:
    # Never trust a user ID supplied in a request body or a mock browser session.
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Sign in required")
    token = authorization[7:].strip()
    if not token or token.startswith("local-token-"):
        raise HTTPException(401, "Invalid session")
    url = os.getenv("SUPABASE_URL")
    key = os.getenv("SUPABASE_PUBLISHABLE_KEY") or os.getenv("SUPABASE_ANON_KEY")
    if not url or not key:
        raise HTTPException(503, "Authentication service is not configured")
    # No service-role client; each request gets its own RLS-scoped client.
    # Reject accidental use of a privileged key, including legacy secret JWTs.
    if key.startswith("sb_secret_"):
        raise HTTPException(503, "Authentication service is not configured")
    if not key.startswith("sb_publishable_"):
        import base64
        try:
            payload = key.split(".")[1]
            claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
            if claims.get("role") != "anon":
                raise ValueError("Expected anon key")
        except Exception:
            raise HTTPException(503, "Authentication service is not configured")
    try:
        db = create_client(url, key)
        user = db.auth.get_user(token).user
        if not user:
            raise ValueError("No verified user")
        user_id = str(UUID(str(user.id)))
        db.postgrest.auth(token)
    except Exception:
        raise HTTPException(401, "Session could not be verified")
    return UserContext(user_id, db)

def own_trip(ctx: UserContext, trip_id: int):
    result = ctx.db.table("trips").select("*").eq("id", trip_id).eq("user_id", ctx.user_id).execute()
    if not result.data:
        raise HTTPException(404, "Trip not found")
    return dict(result.data[0])

def generate_draft_text(system_prompt: str, prompt: str):
    # Explicit model selection is required; never fall back to a retired model.
    api_key=os.getenv("GEMINI_API_KEY")
    model_name=os.getenv("GEMINI_MODEL")
    if not api_key or not model_name:
        raise HTTPException(503,"AI planning is not configured")
    with genai.Client(api_key=api_key,http_options=genai_types.HttpOptions(timeout=25000)) as client:
        response=client.models.generate_content(
            model=model_name, contents=prompt,
            config=genai_types.GenerateContentConfig(system_instruction=system_prompt,
                response_mime_type="application/json",max_output_tokens=4096))
        return response.text

# Pydantic Models
class TripCreate(BaseModel):
    user_id: Optional[str] = None  # legacy clients; ignored as identity
    title: str = Field(min_length=1, max_length=160)
    origin: Optional[str] = Field(default=None, max_length=200)
    cities: str = Field(min_length=1, max_length=300)
    transport_mode: Optional[str] = Field(default=None, max_length=40)
    start_date: date
    end_date: date
    ai_prompt: Optional[str] = Field(default=None, max_length=8000)
    budget: Optional[int] = Field(default=None, ge=0, le=1000000000)
    currency_code: Optional[str] = Field(default=None, pattern=r"^[A-Z]{3}$")
    adults: Optional[int] = Field(default=None, ge=1, le=50)
    children: Optional[int] = Field(default=None, ge=0, le=50)

    @model_validator(mode="after")
    def valid_trip(self):
        if not self.title.strip() or not self.cities.strip():
            raise ValueError("Title and destination are required")
        if not 0 <= (self.end_date - self.start_date).days <= 30:
            raise ValueError("Trip dates must be chronological and span at most 31 days")
        return self

class MapAIRequest(BaseModel):
    city: str
    prompt: str

class TripResponse(BaseModel):
    id: int
    title: str
    cities: str
    start_date: str
    end_date: str

class ItineraryItem(BaseModel):
    day: int
    activity: str
    cost: float



# No silent in-memory persistence fallback: a database outage must not expose
# another account's data or claim that an unsaved transaction succeeded.
@app.get("/")
def read_root():
    return {"message": "Welcome to Traveloop API"}

@app.post("/create-trip")
def create_trip(trip: TripCreate, ctx: UserContext = Depends(require_user)):
    if trip.user_id is not None and trip.user_id != ctx.user_id:
        raise HTTPException(403, "User mismatch")
    try:
        result = ctx.db.table("trips").insert({
            "user_id": ctx.user_id, "title": trip.title,
            "cities": trip.cities, "start_date": trip.start_date.isoformat(),
            "end_date": trip.end_date.isoformat(), "origin": trip.origin,
            "transport_mode": trip.transport_mode, "ai_prompt": trip.ai_prompt,
            "total_budget": trip.budget, "adults": trip.adults, "children": trip.children,
            "currency_code": trip.currency_code,
        }).execute()
        return {"id": result.data[0]["id"], "message": "Trip created successfully", "title": trip.title}
    except Exception:
        raise HTTPException(503, "Trip could not be saved")

@app.get("/trips")
def get_trips(ctx: UserContext = Depends(require_user)):
    try:
        return ctx.db.table("trips").select("*").eq("user_id", ctx.user_id).execute().data
    except Exception:
        raise HTTPException(503, "Trips could not be loaded")

@app.get("/trips/{trip_id}")
def get_trip_details(trip_id: int, ctx: UserContext = Depends(require_user)):
    try:
        trip = own_trip(ctx, trip_id)
        itinerary = ctx.db.table("itinerary").select("*").eq("trip_id", trip_id).order("day").execute().data
        budget = ctx.db.table("expenses").select("*").eq("trip_id", trip_id).execute().data
        checklist = ctx.db.table("checklist").select("*").eq("trip_id", trip_id).execute().data
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(503, "Trip could not be loaded")
    trip["itinerary"] = [
        {"day": d, "activities": [
            {"time": i["time"], "name": i.get("activity") or "Activity", "cost": i["cost"]}
            for i in itinerary if i["day"] == d
        ]} for d in sorted({i["day"] for i in itinerary})
    ]
    trip["budget"] = [{"category": row["category"], "amount": row["amount"]} for row in budget]
    trip["checklist"] = [{"item": row["item"], "done": row["status"]} for row in checklist]
    trip["eco_impact"] = None
    return trip

class ActivityInput(BaseModel):
    time: str = "10:00 AM"
    name: str = Field(min_length=1, max_length=500)
    cost: float = Field(default=0, ge=0, allow_inf_nan=False)

class DayInput(BaseModel):
    day: int = Field(ge=0)
    activities: list[ActivityInput] = Field(default_factory=list, max_length=500)

class ExpenseInput(BaseModel):
    category: str = Field(min_length=1, max_length=200)
    amount: float = Field(default=0, ge=0, allow_inf_nan=False)

class ChecklistInput(BaseModel):
    item: str = Field(min_length=1, max_length=500)
    done: bool = False

class TripUpdate(BaseModel):
    itinerary: Optional[list[DayInput]] = Field(default=None, max_length=365)
    budget: Optional[list[ExpenseInput]] = Field(default=None, max_length=500)
    checklist: Optional[list[ChecklistInput]] = Field(default=None, max_length=500)

@app.put("/trips/{trip_id}")
def update_trip(trip_id: int, data: TripUpdate, ctx: UserContext = Depends(require_user)):
    try:
        own_trip(ctx, trip_id)
        # One database transaction: a bad insert cannot erase the previous rows.
        ctx.db.rpc("replace_owned_trip_details", {
            "p_trip_id": trip_id, "p_details": data.model_dump(exclude_none=True)
        }).execute()
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(503, "Trip update failed; please retry")
    return {"status": "success", "message": "Trip updated"}

@app.post("/generate-itinerary", dependencies=[Depends(require_user)])
def generate_itinerary(prompt: str = Body(..., embed=True, min_length=1, max_length=8000)):
    """
    Actual AI generation endpoint using Gemini.
    """

    system_prompt = """
Return a JSON object with itinerary, budget, and checklist arrays.
Use only the requested dates, numbering consecutive days from 1. Include
transport on actual travel dates only; never assume overnight travel.
Every activity is an unverified suggestion, with cost an estimate for the
whole group in the requested currency, not a confirmed quote. Choose
plausible places; do not claim verified hours, bookings or journey times.
Use a date-appropriate draft; no completed checklist items.
Schema:
{"itinerary":[{"day":1,"activities":[{"time":"09:00 AM","name":"Suggested activity","cost":0}]}],
 "budget":[{"category":"Estimated transport","amount":0}],
 "checklist":[{"item":"Confirm actual travel details","done":false}]}
"""
    try:
        response_text = generate_draft_text(system_prompt,prompt)
        
        # Clean markdown formatting if AI hallucinated backticks
        clean_text = response_text.strip()
        if clean_text.startswith("```json"):
            clean_text = clean_text[7:]
        if clean_text.startswith("```"):
            clean_text = clean_text[3:]
        if clean_text.endswith("```"):
            clean_text = clean_text[:-3]
            
        itinerary_data = json.loads(clean_text.strip())
        draft = TripUpdate.model_validate(itinerary_data)
        if not draft.itinerary or draft.budget is None or draft.checklist is None:
            raise ValueError("Incomplete AI draft")
        itinerary_data = draft.model_dump(exclude_none=True)
        for item in itinerary_data["checklist"]:
            item["done"] = False
        itinerary_data["verification"] = "unverified_draft"
        
        return {
            "status": "success",
            "data": itinerary_data
        }
    except Exception:
        raise HTTPException(status_code=503, detail="AI draft could not be generated. Existing trip data is unchanged.")


class ActualExpense(BaseModel):
    client_id: UUID
    category: str = Field(min_length=1, max_length=100)
    amount: Decimal = Field(gt=0, le=1000000000, max_digits=13, decimal_places=2)
    currency: str = Field(pattern=r"^[A-Z]{3}$")
    spent_on: date
    description: str = Field(default="", max_length=300)

    @model_validator(mode="after")
    def validate_category(self):
        if not self.category.strip():
            raise ValueError("Category is required")
        if self.currency in {"JPY", "KRW", "VND", "IDR"} and self.amount != self.amount.to_integral_value():
            raise ValueError("Enter a whole currency amount")
        return self


@app.get("/trips/{trip_id}/actual-expenses")
def list_actual_expenses(trip_id: int, ctx: UserContext = Depends(require_user)):
    try:
        own_trip(ctx, trip_id)
        rows = ctx.db.table("actual_expenses").select("*").eq("trip_id", trip_id).order("spent_on", desc=True).execute().data
        return rows
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(503, "Actual expenses could not be loaded")


@app.post("/trips/{trip_id}/actual-expenses")
def record_actual_expense(trip_id: int, expense: ActualExpense, ctx: UserContext = Depends(require_user)):
    try:
        own_trip(ctx, trip_id)
        # Repeated request with the same client id is idempotent; DB enforces unique pair.
        payload = {"trip_id":trip_id, **expense.model_dump(mode="json")}
        ctx.db.table("actual_expenses").upsert(payload, on_conflict="trip_id,client_id", ignore_duplicates=True).execute()
        return {"status":"success"}
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(503, "Expense could not be saved")


@app.delete("/trips/{trip_id}/actual-expenses/{expense_id}")
def remove_actual_expense(trip_id: int, expense_id: int, ctx: UserContext = Depends(require_user)):
    try:
        own_trip(ctx, trip_id)
        ctx.db.table("actual_expenses").delete().eq("trip_id", trip_id).eq("id", expense_id).execute()
        return {"status":"success"}
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(503, "Expense could not be removed")


@app.post("/planner/day", dependencies=[Depends(require_user)])
def evaluate_day(data: DayPlan):
    """Check a candidate schedule against supplied hours and travel evidence."""
    return plan_day(data)


def checked_plan_date(ctx: UserContext, trip_id: int, selected: date):
    trip = own_trip(ctx, trip_id)
    if not date.fromisoformat(str(trip["start_date"])) <= selected <= date.fromisoformat(str(trip["end_date"])):
        raise HTTPException(422, "Select a date within the trip")


@app.get("/trips/{trip_id}/day-plans/{selected}")
def load_day_plan(trip_id: int, selected: date, ctx: UserContext = Depends(require_user)):
    try:
        checked_plan_date(ctx, trip_id, selected)
        rows = ctx.db.table("day_plans").select("plan,completed").eq("trip_id", trip_id).eq("plan_date", str(selected)).execute().data
        if not rows:
            return {"saved": None}
        parsed = SavedDayPlan.model_validate(rows[0])
        if parsed.plan.plan_date != selected:
            raise ValueError("Mismatch in saved date")
        return {"saved": parsed.model_dump(mode="json"), "result": plan_day(parsed.plan)}
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(503, "Saved day could not be loaded")


@app.put("/trips/{trip_id}/day-plans/{selected}")
def save_day_plan(trip_id: int, selected: date, data: SavedDayPlan, ctx: UserContext = Depends(require_user)):
    try:
        checked_plan_date(ctx, trip_id, selected)
        if selected != data.plan.plan_date:
            raise HTTPException(422, "Plan date must match the selected date")
        result = plan_day(data.plan)
        if not result["feasible"] or not any(s["kind"] == "stop" for s in result["timeline"]):
            raise HTTPException(422, "Save a feasible schedule with at least one stop")
        payload = {"trip_id":trip_id, "plan_date":str(selected), **data.model_dump(mode="json")}
        ctx.db.table("day_plans").upsert(payload, on_conflict="trip_id,plan_date").execute()
        return {"saved": data.model_dump(mode="json"), "result": result}
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(503, "Day plan could not be saved")


@app.post("/planner/dated-day", dependencies=[Depends(require_user)])
def evaluate_dated_day(data: DatedDayPlan):
    return plan_day(data)


def provider_call(ctx: UserContext, kind: str, fn):
    try:
        provider = Geoapify.configured()
        # Reserve quota atomically before contacting an external provider.
        # Missing migration or DB outage must not permit unlimited requests.
        try:
            allowed = ctx.db.rpc("consume_geoapify_quota", {"p_kind": kind}).execute().data
        except Exception:
            raise HTTPException(503, "Location service quota check unavailable") from None
        if allowed is False:
            raise HTTPException(429, "Location service request limit reached. Retry later.")
        if allowed is not True:
            raise HTTPException(503, "Location service quota check unavailable")
        return fn(provider)
    except ProviderError as exc:
        raise HTTPException(exc.status, str(exc)) from None


@app.get("/places")
def get_places(city: str = Query(min_length=2,max_length=200), category: Category = "sights", ctx: UserContext = Depends(require_user)):
    return provider_call(ctx, "places", lambda provider: provider.places(city,category))


@app.post("/route-matrix")
def get_route_matrix(request: MatrixRequest, ctx: UserContext = Depends(require_user)):
    return provider_call(ctx, "matrix", lambda provider: provider.matrix(request))


@app.post("/route")
def generate_route(request: RouteRequest, ctx: UserContext = Depends(require_user)):
    return provider_call(ctx, "route", lambda provider: provider.route(request))


@app.post("/ai/map-places", dependencies=[Depends(require_user)])
def ai_map_places(req: MapAIRequest):
    # Legacy endpoint deliberately disabled; use explicit provider category search.
    raise HTTPException(503, "Use the map's provider-backed category search")


@app.get("/next-stop", dependencies=[Depends(require_user)])
def get_next_stop(lat: float, lng: float, city: str):
    # No fabricated nearest stop; select an actual stop in the map first.
    raise HTTPException(503, "Select a destination in the map to calculate a route")


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
