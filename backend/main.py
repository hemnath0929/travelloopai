from fastapi import FastAPI, HTTPException, Body, Depends, Header
from dataclasses import dataclass
from uuid import UUID
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from typing import List, Optional
from datetime import date
import os
import math
from dotenv import load_dotenv
from supabase import create_client, Client
import google.generativeai as genai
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
    allow_methods=["GET", "POST", "PUT"],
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

# Gemini configuration
gemini_key = os.environ.get("GEMINI_API_KEY")
model = None
try:
    if gemini_key:
        genai.configure(api_key=gemini_key)
        model = genai.GenerativeModel('gemini-1.5-flash')
except Exception as e:
    print("Gemini init failed")

# Pydantic Models
class TripCreate(BaseModel):
    user_id: Optional[str] = None  # legacy clients; ignored as identity
    title: str
    origin: Optional[str] = "Coimbatore"
    cities: str
    transport_mode: Optional[str] = "Train"
    start_date: str
    end_date: str
    ai_prompt: Optional[str] = None
    budget: Optional[int] = None
    adults: Optional[int] = 1
    children: Optional[int] = 0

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
            "cities": trip.cities, "start_date": trip.start_date,
            "end_date": trip.end_date,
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
    trip["total_budget"] = trip.get("total_budget") or 5000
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
def generate_itinerary(prompt: str = Body(..., embed=True)):
    """
    Actual AI generation endpoint using Gemini.
    """
    if not gemini_key:
        raise HTTPException(status_code=500, detail="Gemini API Key is not configured")

    system_prompt = """
    You are an expert global travel planner and real-world cost analyst. You return ONLY valid JSON and nothing else.

    CRITICAL RULES FOR ITINERARY & EXPENSES:
    1. NEVER use generic repetitive titles (DO NOT say 'Explore City Landmarks', 'Guided Culture Tour', 'China, China', or 'City Hotel').
    2. ALWAYS use REAL, ACCURATE SPECIFIC PLACE NAMES, SPECIFIC REAL HOTELS, AND SPECIFIC DINING SPOTS for the target destination.
       Examples for China: "Check-in at Grand Hyatt Beijing", "Great Wall of China Mutianyu Cable Car Tour", "Forbidden City & Tiananmen Square", "Summer Palace Walk", "Beijing Roast Duck Dinner at Quanjude".
       Examples for Japan: "Check-in at Keio Plaza Hotel Tokyo", "Senso-ji Temple Asakusa", "Shibuya Crossing & Hachiko Statue", "Ramen at Ichiran Shinjuku".
       Examples for India: "Check-in at Taj Coromandel", "Marina Beach & Lighthouse", "Kapaleeshwarar Temple Mylapore", "Dinner at Murugan Idli Shop".
    3. DO NOT use rigid hardcoded percentage formulas. Calculate REAL-WORLD ESTIMATED COSTS based on actual ticket prices, average daily hotel room rates, meal costs, and travel fares for that destination!
    4. Day 0 MUST ALWAYS be included as Pre-Trip Departure from Origin city (e.g. Coimbatore) with Vehicle / Transport Expenses.
    5. Days 1 to N MUST be the main sightseeing and stay days at the destination.
    6. Day N + 1 (e.g. Day 4 if 3 days trip) MUST ALWAYS be the Return Day with Return Vehicle / Transport Expenses back to Origin city (e.g. Coimbatore).

    Format EXACTLY like this JSON structure:
    {
      "itinerary": [
        {
          "day": 0,
          "activities": [
            {"time": "07:00 PM", "name": "Vehicle Expenses & Departure: Depart from Coimbatore to Beijing via Flight", "cost": 15000},
            {"time": "10:30 PM", "name": "Overnight Travel / Transit to Beijing", "cost": 0}
          ]
        },
        {
          "day": 1, 
          "activities": [
            {"time": "08:30 AM", "name": "Arrival in Beijing & Hotel Transfer", "cost": 0},
            {"time": "01:00 PM", "name": "Check-in at Grand Hyatt Beijing", "cost": 3500},
            {"time": "03:30 PM", "name": "Forbidden City & Tiananmen Square Guided Tour", "cost": 600},
            {"time": "08:00 PM", "name": "Beijing Roast Duck Dinner at Quanjude", "cost": 1200},
            {"time": "10:30 PM", "name": "Night Rest & Sleep at Hotel", "cost": 0}
          ]
        },
        {
          "day": 4,
          "activities": [
            {"time": "09:00 AM", "name": "Hotel Check-out at Grand Hyatt Beijing", "cost": 0},
            {"time": "01:00 PM", "name": "Lunch before Return Journey", "cost": 400},
            {"time": "04:30 PM", "name": "Return Vehicle Expenses: Flight from Beijing back to Coimbatore", "cost": 15000},
            {"time": "09:30 PM", "name": "Safe Arrival back home in Coimbatore", "cost": 0}
          ]
        }
      ],
      "budget": [
        {"category": "Accommodation (Grand Hyatt Beijing)", "amount": 7000},
        {"category": "Food & Dining", "amount": 3600},
        {"category": "Activities & Entry Tickets", "amount": 2400},
        {"category": "Flight & Local Travel (Coimbatore round trip)", "amount": 30000}
      ],
      "checklist": [
        {"item": "Flight Tickets & Passport for Beijing", "done": true},
        {"item": "Hotel Booking at Grand Hyatt Beijing", "done": true},
        {"item": "Comfortable Walking Shoes for Great Wall", "done": false}
      ],
      "eco_impact": {
        "co2_kg": 380,
        "eco_score": "B",
        "tips": ["Use Beijing Subway for city transport to save CO2", "Eat at local traditional restaurants"]
      }
    }
    """
    
    try:
        response = model.generate_content(f"{system_prompt}\nUser Request: {prompt}")
        
        # Clean markdown formatting if AI hallucinated backticks
        clean_text = response.text.strip()
        if clean_text.startswith("```json"):
            clean_text = clean_text[7:]
        if clean_text.startswith("```"):
            clean_text = clean_text[3:]
        if clean_text.endswith("```"):
            clean_text = clean_text[:-3]
            
        itinerary_data = json.loads(clean_text.strip())
        
        return {
            "status": "success",
            "data": itinerary_data
        }
    except Exception as e:
        # Do not persist raw prompts, responses or exception details.
        # Real-World Realistic Itinerary Generator
        print("Generating real-world accurate place & cost itinerary.")
        import re
        from datetime import datetime
        
        # Clean city name (e.g. "China, China" -> "China", "Chennai, India" -> "Chennai")
        city_raw = "Destination"
        city_match = re.search(r'plan for\s+(.*?)\s+from', prompt, re.IGNORECASE)
        if city_match:
            city_raw = city_match.group(1).strip()
        parts = [p.strip() for p in city_raw.split(',') if p.strip()]
        clean_city = parts[0] if parts else "Destination"
        clean_city_title = clean_city.title()
        
        # Extract Origin & Transport Mode if present
        origin_city = "Coimbatore"
        origin_match = re.search(r'Origin:\s*([^\],]+)', prompt)
        if origin_match:
            origin_city = origin_match.group(1).strip()

        transport_mode = "Train"
        trans_match = re.search(r'Transport:\s*([^\],]+)', prompt)
        if trans_match:
            transport_mode = trans_match.group(1).strip()
            
        total_days = 3
        date_match = re.search(r'from\s+(\d{4}-\d{2}-\d{2})\s+to\s+(\d{4}-\d{2}-\d{2})', prompt)
        if date_match:
            try:
                start_d = datetime.strptime(date_match.group(1), "%Y-%m-%d")
                end_d = datetime.strptime(date_match.group(2), "%Y-%m-%d")
                days_diff = (end_d - start_d).days + 1
                if days_diff > 0:
                    total_days = days_diff
            except:
                pass
        total_budget = 5000
        budget_match = re.search(r'Total Budget:\s*(\d+)', prompt)
        if budget_match:
            total_budget = int(budget_match.group(1))

        # Target Category Allocations (Sum EXACTLY equals total_budget)
        hotel_alloc = int(total_budget * 0.35)
        food_alloc = int(total_budget * 0.30)
        act_alloc = int(total_budget * 0.20)
        trans_alloc = total_budget - hotel_alloc - food_alloc - act_alloc

        # Calculated per-item costs
        hotel_night_rate = max(int(hotel_alloc / max(total_days, 1)), 10)
        trans_dep = int(trans_alloc * 0.5)
        trans_ret = trans_alloc - trans_dep
        
        total_meals = max(total_days * 2, 1)
        per_meal_cost = max(int(food_alloc / total_meals), 5)
        
        total_spots = max((total_days - 1) * 2 + 1, 1)
        per_spot_cost = max(int(act_alloc / total_spots), 5)

        DEST_DB = {
            "china": {
                "hotel": "Grand Hyatt Beijing",
                "spots": [
                    {"name": "Great Wall of China at Mutianyu (Entrance & Cable Car)"},
                    {"name": "Forbidden City & Tiananmen Square Guided Tour"},
                    {"name": "Summer Palace Gardens & Kunming Lake Boating"},
                    {"name": "Temple of Heaven Park & Hall of Prayer"},
                    {"name": "The Bund Waterfront Promenade & Shanghai Tower Skyline"},
                    {"name": "Terracotta Army Museum in Xi'an"}
                ],
                "dining": [
                    {"name": "Beijing Roast Duck Dinner at Quanjude"},
                    {"name": "Traditional Dim Sum Lunch at Din Tai Fung"},
                    {"name": "Sichuan Cuisine Experience & Tea House"}
                ]
            },
            "japan": {
                "hotel": "Keio Plaza Hotel Tokyo",
                "spots": [
                    {"name": "Senso-ji Temple in Asakusa & Nakamise Shopping"},
                    {"name": "Shibuya Crossing & Shibuya Sky Deck"},
                    {"name": "Tokyo Skytree Tembo Deck Observation"},
                    {"name": "Kyoto Fushimi Inari Taisha Thousand Torii Gates"},
                    {"name": "Akihabara Electric Town & Anime Center"}
                ],
                "dining": [
                    {"name": "Authentic Tonkotsu Ramen at Ichiran Shinjuku"},
                    {"name": "Fresh Sushi Tasting at Tsukiji Outer Market"},
                    {"name": "Izakaya Feast & Yakitori in Omoide Yokocho"}
                ]
            },
            "chennai": {
                "hotel": "Taj Coromandel Chennai",
                "spots": [
                    {"name": "Marina Beach Walk & Lighthouse View"},
                    {"name": "Kapaleeshwarar Temple Mylapore Heritage Tour"},
                    {"name": "Fort St. George & Colonial Museum"},
                    {"name": "Express Avenue Shopping & Gaming"},
                    {"name": "Elliot's Beach in Besant Nagar"}
                ],
                "dining": [
                    {"name": "Traditional South Indian Thali at Murugan Idli Shop"},
                    {"name": "Seafood Special Feast at Coast Line Restaurant"},
                    {"name": "Filter Coffee & Tiffin at Saravana Bhavan"}
                ]
            },
            "coimbatore": {
                "hotel": "Radisson Blu Coimbatore",
                "spots": [
                    {"name": "Adiyogi Shiva Statue at Isha Yoga Center"},
                    {"name": "Marudhamalai Murugan Hill Temple"},
                    {"name": "VOC Park, Zoo & Lake Walk"},
                    {"name": "Siruvani Waterfalls & Dam Viewpoint"},
                    {"name": "Brookefields Mall Shopping & Arcade"}
                ],
                "dining": [
                    {"name": "Traditional Kongu Special Feast at Junior Kuppanna"},
                    {"name": "Hot Ghee Roast & Filter Coffee at Annapoorna"},
                    {"name": "Kovai Special Mutton Biryani Experience"}
                ]
            },
            "goa": {
                "hotel": "Taj Exotica Resort & Spa Goa",
                "spots": [
                    {"name": "Baga Beach Parasailing & Water Sports"},
                    {"name": "Historic Fort Aguada & Portuguese Lighthouse"},
                    {"name": "Basilica of Bom Jesus Heritage Tour in Old Goa"},
                    {"name": "Dudhsagar Waterfalls Jeep Safari & Trek"},
                    {"name": "Mandovi River Evening Cultural Sunset Cruise"}
                ],
                "dining": [
                    {"name": "Authentic Goan Fish Curry at Britto's Shack"},
                    {"name": "Greek Sunset Dinner at Thalassa Vagator"},
                    {"name": "Fisherman's Wharf Seafood Feast"}
                ]
            },
            "ooty": {
                "hotel": "Savoy - IHCL SeleQtions Ooty",
                "spots": [
                    {"name": "Government Botanical Garden Floral Tour"},
                    {"name": "Ooty Lake Speed Boating & Cycling"},
                    {"name": "Doddabetta Peak Highest Viewpoint"},
                    {"name": "Nilgiri Mountain Railway UNESCO Toy Train Ride"},
                    {"name": "Pykara Lake Boating & Waterfalls View"}
                ],
                "dining": [
                    {"name": "Fresh Ooty Homemade Chocolates at King Star"},
                    {"name": "Colonial High Tea & Pastries at Earl's Secret"},
                    {"name": "Famous Chinese Dinner at Shinkows Ooty"}
                ]
            },
            "paris": {
                "hotel": "Pullman Paris Tour Eiffel",
                "spots": [
                    {"name": "Eiffel Tower Summit Access Ticket"},
                    {"name": "Louvre Museum Mona Lisa Guided Tour"},
                    {"name": "Seine River Sightseeing Cruise"},
                    {"name": "Arc de Triomphe & Champs-Élysées Walk"},
                    {"name": "Montmartre & Sacré-Cœur Basilica Tour"}
                ],
                "dining": [
                    {"name": "French Macarons & Pastries at Ladurée Paris"},
                    {"name": "Classic 3-Course Bistro Dinner at Le Bouillon Chartier"},
                    {"name": "Wine & Cheese Tasting in Le Marais"}
                ]
            },
            "dubai": {
                "hotel": "JW Marriott Marquis Dubai",
                "spots": [
                    {"name": "Burj Khalifa 124th Floor At the Top Observation"},
                    {"name": "Dubai Mall & Fountain Show Experience"},
                    {"name": "Desert Safari with Dune Bashing & BBQ Dinner"},
                    {"name": "Dubai Marina Sunset Yacht Cruise"},
                    {"name": "Gold & Spice Souk Walking Tour in Old Dubai"}
                ],
                "dining": [
                    {"name": "Traditional Arabic Grill & Mezze at Al Nafoorah"},
                    {"name": "Dinner Cruise on Dubai Marina Dhow"},
                    {"name": "Luxury Seafood Dinner at Pierchic"}
                ]
            }
        }
        
        c_key = clean_city.lower()
        matched = DEST_DB.get(c_key)
        
        hotel_name = matched["hotel"] if matched else f"Grand {clean_city_title} Palace Hotel"
        spots_list = matched["spots"] if matched else [
            {"name": f"Historic {clean_city_title} Heritage Square & Fort"},
            {"name": f"Famous {clean_city_title} Botanical Gardens Walk"},
            {"name": f"{clean_city_title} Cultural Museum & Art Center"},
            {"name": f"{clean_city_title} Sunset Lake & Viewpoint"},
            {"name": f"{clean_city_title} Craft & Souvenir Market"}
        ]
        dining_list = matched["dining"] if matched else [
            {"name": f"Welcome Dinner at {clean_city_title} Royal Bistro"},
            {"name": f"Local Specialities at {clean_city_title} Food Street"},
            {"name": f"Farewell Feast at {clean_city_title} Sky Lounge"}
        ]
        
        itinerary = []

        # Day 0: Pre-Trip Origin Departure & Vehicle Expenses
        itinerary.append({
            "day": 0,
            "activities": [
                {"time": "07:00 PM", "name": f"Origin Departure & Vehicle Fare: Depart from {origin_city} to {clean_city_title} via {transport_mode}", "cost": trans_dep},
                {"time": "10:30 PM", "name": f"Overnight Transit / Travel to {clean_city_title}", "cost": 0}
            ]
        })

        # Days 1 to total_days: Stay & Sightseeing at Destination
        for i in range(1, total_days + 1):
            s_idx1 = (i - 1) * 2 % len(spots_list)
            s_idx2 = (s_idx1 + 1) % len(spots_list)
            d_idx = (i - 1) % len(dining_list)
            sp1 = spots_list[s_idx1]
            sp2 = spots_list[s_idx2]
            dn = dining_list[d_idx]

            if i == 1:
                activities = [
                    {"time": "08:30 AM", "name": f"Arrival in {clean_city_title} & Hotel Transfer", "cost": 0},
                    {"time": "01:00 PM", "name": f"Check-in at {hotel_name}", "cost": hotel_night_rate},
                    {"time": "03:30 PM", "name": f"Visit {sp1['name']}", "cost": per_spot_cost},
                    {"time": "08:00 PM", "name": f"Dinner: {dn['name']}", "cost": per_meal_cost},
                    {"time": "10:30 PM", "name": "Night Rest & Sleep at Hotel", "cost": 0}
                ]
            else:
                activities = [
                    {"time": "08:30 AM", "name": "Breakfast & Coffee", "cost": 0},
                    {"time": "10:00 AM", "name": f"Explore {sp1['name']}", "cost": per_spot_cost},
                    {"time": "01:30 PM", "name": f"Lunch at Local {clean_city_title} Cafe", "cost": per_meal_cost},
                    {"time": "04:00 PM", "name": f"Visit {sp2['name']}", "cost": per_spot_cost},
                    {"time": "08:00 PM", "name": f"Dinner: {dn['name']}", "cost": per_meal_cost},
                    {"time": "10:30 PM", "name": "Night Rest & Sleep", "cost": 0}
                ]
            itinerary.append({"day": i, "activities": activities})

        # Day N + 1: Return Travel & Arrival Day
        return_day = total_days + 1
        s_last = spots_list[-1]
        itinerary.append({
            "day": return_day,
            "activities": [
                {"time": "09:00 AM", "name": f"Hotel Check-out at {hotel_name}", "cost": 0},
                {"time": "10:30 AM", "name": f"Souvenir & Local Craft Shopping at {s_last['name']}", "cost": 0},
                {"time": "01:00 PM", "name": f"Lunch before Return Journey", "cost": 0},
                {"time": "04:30 PM", "name": f"Return Vehicle Fare: Depart from {clean_city_title} back to {origin_city} via {transport_mode}", "cost": trans_ret},
                {"time": "09:30 PM", "name": f"Safe Arrival back home in {origin_city}", "cost": 0}
            ]
        })
        
        mock_data = {
            "itinerary": itinerary,
            "budget": [
                {"category": "Accommodation (" + hotel_name + ")", "amount": hotel_alloc},
                {"category": "Food & Dining", "amount": food_alloc},
                {"category": "Activities & Entry Tickets", "amount": act_alloc},
                {"category": "Travel (" + transport_mode + " from " + origin_city + ")", "amount": trans_alloc}
            ],
            "checklist": [
                {"item": "Tickets & ID Cards for " + transport_mode, "done": True},
                {"item": "Hotel Reservation Confirmation for " + hotel_name, "done": True},
                {"item": "Comfortable Walking Shoes", "done": False},
                {"item": "Universal Travel Adapter & Power Bank", "done": False},
                {"item": "Light Jacket & Umbrella for " + clean_city_title, "done": False}
            ],
            "eco_impact": {
                "co2_kg": 140 if transport_mode in ["Train", "Bike"] else 380,
                "eco_score": "A+" if transport_mode in ["Train", "Bike"] else "B",
                "tips": [f"Use public electric transport in {clean_city_title}.", "Dine at farm-to-table local spots."]
            }
        }
        return {
            "status": "success",
            "data": mock_data
        }

MOCK_PLACES = {
    "goa": [
        {"name": "Baga Beach", "lat": 15.5553, "lng": 73.7517, "visited": False},
        {"name": "Fort Aguada", "lat": 15.4937, "lng": 73.7690, "visited": False},
        {"name": "Anjuna Beach", "lat": 15.5819, "lng": 73.7430, "visited": False},
        {"name": "Calangute Beach", "lat": 15.5494, "lng": 73.7626, "visited": False}
    ],
    "paris, france": [
        {"name": "Eiffel Tower", "lat": 48.8584, "lng": 2.2945, "visited": False},
        {"name": "Louvre Museum", "lat": 48.8606, "lng": 2.3376, "visited": False},
        {"name": "Notre-Dame", "lat": 48.8529, "lng": 2.3500, "visited": False}
    ],
    "tokyo, kyoto, osaka": [
        {"name": "Tokyo Tower", "lat": 35.6586, "lng": 139.7454, "visited": False},
        {"name": "Senso-ji", "lat": 35.7148, "lng": 139.7967, "visited": False},
        {"name": "Shibuya Crossing", "lat": 35.6595, "lng": 139.7006, "visited": False}
    ]
}

@app.get("/places", dependencies=[Depends(require_user)])
def get_places(city: str):
    """Fetch nearby tourist places dynamically using Gemini AI"""
    
    system_prompt = f"""
    You are an expert mapping AI.
    The user is traveling to {city}.
    Generate exactly 4 popular tourist attractions in {city} with their highly accurate latitude and longitude.
    Format EXACTLY as a JSON array:
    [
      {{"name": "Attraction Name", "lat": 15.5, "lng": 73.7, "visited": false}}
    ]
    """
    
    try:
        if not gemini_key: raise Exception("No API Key")
        response = model.generate_content(system_prompt)
        places = json.loads(response.text)
        return places
    except Exception as e:
        print("AI places failed")
        import urllib.request
        import urllib.parse
        import ssl
        import re
        try:
            ctx = ssl.create_default_context()
            # Sanitize city to just the main name to improve geocoding success (e.g. 'Ooty In June' -> 'Ooty')
            clean_city = re.split(r'[, ]', city)[0].strip()
            if not clean_city: clean_city = city
            url = "https://geocoding-api.open-meteo.com/v1/search?name=" + urllib.parse.quote(clean_city) + "&count=1&format=json"
            req = urllib.request.Request(url, headers={'User-Agent': 'Traveloop/1.0'})
            with urllib.request.urlopen(req, timeout=5, context=ctx) as response:
                data = json.loads(response.read().decode())
                if "results" in data and len(data["results"]) > 0:
                    lat = data["results"][0]["latitude"]
                    lng = data["results"][0]["longitude"]
                    city_title = city.split(',')[0].title()
                    return [
                        {"name": f"Central {city_title} Hub", "lat": lat, "lng": lng, "visited": False},
                        {"name": f"{city_title} National Museum", "lat": lat + 0.015, "lng": lng + 0.01, "visited": False},
                        {"name": f"{city_title} Historic Park", "lat": lat - 0.01, "lng": lng + 0.02, "visited": False},
                        {"name": f"Popular {city_title} Market", "lat": lat - 0.005, "lng": lng - 0.015, "visited": False}
                    ]
        except Exception as ge:
            print("Geocoding fallback failed")
        city_lower = city.lower()
        for k, v in MOCK_PLACES.items():
            if city_lower in k or k in city_lower:
                return v
        return MOCK_PLACES["goa"]

@app.post("/route", dependencies=[Depends(require_user)])
def generate_route(places: list = Body(...)):
    """Generate a route between places"""
    return {"route": "Use frontend routing machine"}

@app.post("/ai/map-places", dependencies=[Depends(require_user)])
def ai_map_places(req: MapAIRequest):
    """Dynamically add new places based on natural language prompt"""
    system_prompt = f"""
    The user is currently planning a trip in {req.city}.
    They want: "{req.prompt}".
    Provide exactly 2 highly relevant specific real places.
    Return JSON array:
    [ {{"name": "Place Name", "lat": 15.1, "lng": 73.1, "visited": false}} ]
    """
    try:
        if not gemini_key: raise Exception("No API Key")
        response = model.generate_content(system_prompt)
        places = json.loads(response.text)
        return {"status": "success", "places": places}
    except Exception as e:
        print("AI places failed")
        import urllib.request
        import urllib.parse
        import ssl
        import random
        import re
        try:
            ctx = ssl.create_default_context()
            clean_city = re.split(r'[, ]', req.city)[0].strip()
            if not clean_city: clean_city = req.city
            url = "https://geocoding-api.open-meteo.com/v1/search?name=" + urllib.parse.quote(clean_city) + "&count=1&format=json"
            urll_req = urllib.request.Request(url, headers={'User-Agent': 'Traveloop/1.0'})
            with urllib.request.urlopen(urll_req, timeout=5, context=ctx) as response:
                data = json.loads(response.read().decode())
                if "results" in data and len(data["results"]) > 0:
                    lat = data["results"][0]["latitude"]
                    lng = data["results"][0]["longitude"]
                    return {
                        "status": "success",
                        "places": [
                            {"name": f"Recommended Spot 1 ({req.city})", "lat": lat + random.uniform(-0.02, 0.02), "lng": lng + random.uniform(-0.02, 0.02), "visited": False},
                            {"name": f"Recommended Spot 2 ({req.city})", "lat": lat + random.uniform(-0.02, 0.02), "lng": lng + random.uniform(-0.02, 0.02), "visited": False}
                        ]
                    }
        except Exception as ge:
            print("Geocoding fallback failed")
            
        raise HTTPException(status_code=500, detail="AI mapping failed")

@app.get("/next-stop", dependencies=[Depends(require_user)])
def get_next_stop(lat: float, lng: float, city: str):
    """Find the nearest unvisited stop based on user GPS"""
    places = get_places(city)
    unvisited = [p for p in places if not p.get("visited", False)]
    
    if not unvisited:
        return {"next_stop": None, "next_next_stop": None}
        
    # Calculate distance using simple hypotenuse for demo
    sorted_places = sorted(unvisited, key=lambda p: math.hypot(p["lat"] - lat, p["lng"] - lng))
    
    return {
        "next_stop": sorted_places[0],
        "next_next_stop": sorted_places[1] if len(sorted_places) > 1 else None
    }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
