"""Deterministic feasibility engine. No AI, network, or invented travel times.

Input evidence is caller-supplied; this verifies scheduling constraints, not
whether an external source is truthful. Minutes refer to one local calendar day.
"""
from pydantic import BaseModel, Field, model_validator, AwareDatetime
from typing import Literal
from itertools import permutations
from datetime import date, datetime, timezone
from math import ceil
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


class Stop(BaseModel):
    id: str = Field(min_length=1, max_length=80)
    name: str = Field(min_length=1, max_length=160)
    duration: int = Field(gt=0, le=1440)
    availability: Literal["confirmed", "closed", "unknown"]
    opens: int | None = Field(default=None, ge=0, le=1440)
    closes: int | None = Field(default=None, ge=0, le=1440)
    source: str | None = Field(default=None, max_length=300)
    last_admission: int | None = Field(default=None, ge=0, le=1440)
    checked_on: date | None = None

    @model_validator(mode="after")
    def validate_window(self):
        if self.availability == "confirmed" and (
            self.opens is None or self.closes is None or self.opens >= self.closes
            or not self.source or not self.source.strip()
        ):
            raise ValueError("Confirmed opening hours require a valid window and source")
        if self.last_admission is not None and (
            self.availability != "confirmed" or not self.opens <= self.last_admission <= self.closes
        ):
            raise ValueError("Last admission must fall within confirmed hours")
        return self


class EvidencePoint(BaseModel):
    lat: float = Field(ge=-90,le=90,allow_inf_nan=False)
    lng: float = Field(ge=-180,le=180,allow_inf_nan=False)

class MatrixEvidence(BaseModel):
    provider: Literal["Geoapify"]
    mode: Literal["drive","walk","bicycle"]
    retrieved_at: AwareDatetime
    duration_seconds: float = Field(gt=0,le=86400,allow_inf_nan=False)
    distance_m: float = Field(gt=0,allow_inf_nan=False)
    buffer_minutes: int = Field(ge=0,le=60)
    from_point: EvidencePoint
    to_point: EvidencePoint

class Leg(BaseModel):
    start: str = Field(min_length=1, max_length=80)
    end: str = Field(min_length=1, max_length=80)
    minutes: int = Field(gt=0, le=1440)
    source: str = Field(min_length=1, max_length=300)
    checked_on: date | None = None
    matrix_evidence: MatrixEvidence | None = None

    @model_validator(mode="after")
    def validate_matrix(self):
        e=self.matrix_evidence
        if e and (self.minutes != ceil(e.duration_seconds/60)+e.buffer_minutes
                  or self.source != "Geoapify route matrix estimate"
                  or self.checked_on != e.retrieved_at.astimezone(timezone.utc).date()
                  or e.from_point == e.to_point):
            raise ValueError("Imported route evidence does not match the leg")
        return self


class Break(BaseModel):
    location: str
    start: int = Field(ge=0, lt=1440)
    end: int = Field(gt=0, le=1440)


class DayPlan(BaseModel):
    start: int = Field(ge=0, lt=1440)
    end: int = Field(gt=0, le=1440)
    hub: str = Field(min_length=1, max_length=80)
    return_buffer: int = Field(default=0, ge=0, le=240)
    stops: list[Stop] = Field(max_length=7)
    legs: list[Leg] = Field(max_length=80)
    meal: Break | None = None

    @model_validator(mode="after")
    def validate_inputs(self):
        if self.start >= self.end or self.return_buffer >= self.end - self.start:
            raise ValueError("Invalid day or return buffer")
        ids = [s.id for s in self.stops]
        if len(set(ids)) != len(ids) or self.hub in ids:
            raise ValueError("Stop identifiers must be unique and different from the hub")
        locations = set(ids) | {self.hub}
        pairs = [(l.start, l.end) for l in self.legs]
        if len(set(pairs)) != len(pairs) or any(a == b or a not in locations or b not in locations for a,b in pairs):
            raise ValueError("Legs must be unique, directed, and reference known locations")
        imported_positions={}
        for leg in self.legs:
            if not leg.matrix_evidence: continue
            for loc,point in [(leg.start,leg.matrix_evidence.from_point),(leg.end,leg.matrix_evidence.to_point)]:
                if loc in imported_positions and imported_positions[loc] != point:
                    raise ValueError("Imported legs disagree on a location's coordinates")
                imported_positions[loc]=point
        if self.meal and (self.meal.location not in locations or
                          (self.meal.location != self.hub and not any(s.id == self.meal.location and s.availability == "confirmed" and s.opens <= self.meal.start < self.meal.end <= s.closes and (s.last_admission is None or self.meal.start <= s.last_admission) for s in self.stops)) or
                          not self.start <= self.meal.start < self.meal.end <= self.end):
            raise ValueError("Meal must be within the day at a known location")
        return self


class DatedDayPlan(DayPlan):
    plan_date: date
    timezone: str = Field(min_length=1, max_length=80)
    hub_name: str = Field(min_length=1, max_length=80)

    @model_validator(mode="after")
    def validate_evidence(self):
        try:
            destination_zone = ZoneInfo(self.timezone)
        except (ZoneInfoNotFoundError, ValueError):
            raise ValueError("Use a valid IANA timezone")
        if not self.hub_name.strip():
            raise ValueError("Hub name required")
        now = datetime.now(timezone.utc)
        manual_limit = min(now.astimezone(destination_zone).date(), self.plan_date)
        # Imported checked_on is the UTC date of its provider timestamp.
        # Preserve the existing UTC calendar contract for saved matrix legs.
        imported_limit = min(now.date(), self.plan_date)
        for stop in self.stops:
            if stop.availability != "unknown" and (
                not stop.source or not stop.source.strip() or not stop.checked_on
                or stop.checked_on > manual_limit
            ):
                raise ValueError("Checked opening status requires source and evidence date")
        for leg in self.legs:
            limit = imported_limit if leg.matrix_evidence else manual_limit
            if not leg.source.strip() or not leg.checked_on or leg.checked_on > limit:
                raise ValueError("Travel leg requires source and evidence date")
        return self


class SavedDayPlan(BaseModel):
    plan: DatedDayPlan
    completed: list[str] = Field(default_factory=list, max_length=7)

    @model_validator(mode="after")
    def valid_progress(self):
        result = plan_day(self.plan)
        eligible = {s["id"] for s in result["timeline"] if s["kind"] == "stop"}
        if len(set(self.completed)) != len(self.completed) or not set(self.completed) <= eligible:
            raise ValueError("Mark only scheduled stops as completed")
        return self


def plan_day(p: DayPlan) -> dict:
    legs = {(l.start, l.end): l.minutes for l in p.legs}
    sources = {(l.start, l.end):l.source for l in p.legs}
    stops = {s.id: s for s in p.stops if s.availability == "confirmed"}
    def travel(a, b):
        return 0 if a == b else legs.get((a,b))
    best = None
    # Every selected stop and the optional fixed meal are ordered exhaustively.
    # Bound candidate count above to prevent combinatorial API resource abuse.
    for count in range(len(stops), -1, -1):
        for order in permutations(stops, count):
            variants = [order] if not p.meal else [
                order[:i] + (None,) + order[i:] for i in range(count+1)
            ]
            for sequence in variants:
                t, at, timeline = p.start, p.hub, []
                for item in sequence:
                    stop = stops[item] if item is not None else None
                    location = stop.id if stop else p.meal.location
                    leg = travel(at, location)
                    if leg is None:
                        break
                    arrival = t + leg
                    begin = max(arrival, stop.opens) if stop else p.meal.start
                    finish = begin + stop.duration if stop else p.meal.end
                    if ((stop and (finish > stop.closes or (stop.last_admission is not None and begin > stop.last_admission))) or
                        (not stop and arrival > begin) or finish > p.end):
                        break
                    timeline.append({"kind":"stop" if stop else "meal", "id":item,
                                     "location":location, "name": stop.name if stop else "Meal break",
                                     "arrival":arrival,"start":begin,"end":finish,
                                     "travel_minutes":leg,"travel_source":sources.get((at,location))})
                    t, at = finish, location
                else:
                    leg = travel(at, p.hub)
                    if leg is not None and t + leg + p.return_buffer <= p.end:
                        end = t + leg
                        score = (-count, end, tuple(order))
                        if best is None or score < best[0]:
                            best = (score, timeline, end, leg)
        if best is not None:
            break
    selected = {item["id"] for item in best[1] if item["kind"] == "stop"} if best else set()
    excluded = []
    for stop in p.stops:
        if stop.id in selected:
            continue
        reason = ("Closed on selected date" if stop.availability == "closed" else
                  "Opening hours not confirmed" if stop.availability == "unknown" else
                  "Confirmed routes and time windows cannot fit this stop into the selected plan")
        excluded.append({"id":stop.id,"name":stop.name,"reason":reason})
    return {"feasible":best is not None, "timeline":best[1] if best else [],
            "return_at":best[2] if best else None, "return_travel_minutes":best[3] if best else None,
            "return_buffer":p.return_buffer, "excluded":excluded,
            "evidence":"Schedule feasibility from supplied data; verify source accuracy independently.",
            "warnings": [f"{s.name}: last admission unknown; check before travel."
                         for s in p.stops if s.id in selected and s.last_admission is None]}
