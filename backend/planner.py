"""Deterministic feasibility engine. No AI, network, or invented travel times.

Input evidence is caller-supplied; this verifies scheduling constraints, not
whether an external source is truthful. Minutes refer to one local calendar day.
"""
from pydantic import BaseModel, Field, model_validator
from typing import Literal
from itertools import permutations


class Stop(BaseModel):
    id: str = Field(min_length=1, max_length=80)
    name: str = Field(min_length=1, max_length=160)
    duration: int = Field(gt=0, le=1440)
    availability: Literal["confirmed", "closed", "unknown"]
    opens: int | None = Field(default=None, ge=0, le=1440)
    closes: int | None = Field(default=None, ge=0, le=1440)
    source: str | None = Field(default=None, max_length=300)

    @model_validator(mode="after")
    def validate_window(self):
        if self.availability == "confirmed" and (
            self.opens is None or self.closes is None or self.opens >= self.closes
            or not self.source or not self.source.strip()
        ):
            raise ValueError("Confirmed opening hours require a valid window and source")
        return self


class Leg(BaseModel):
    start: str = Field(min_length=1, max_length=80)
    end: str = Field(min_length=1, max_length=80)
    minutes: int = Field(gt=0, le=1440)
    source: str = Field(min_length=1, max_length=300)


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
        if self.meal and (self.meal.location not in locations or
                          (self.meal.location != self.hub and not any(s.id == self.meal.location and s.availability == "confirmed" and s.opens <= self.meal.start < self.meal.end <= s.closes for s in self.stops)) or
                          not self.start <= self.meal.start < self.meal.end <= self.end):
            raise ValueError("Meal must be within the day at a known location")
        return self


def plan_day(p: DayPlan) -> dict:
    legs = {(l.start, l.end): l.minutes for l in p.legs}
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
                    if ((stop and finish > stop.closes) or
                        (not stop and arrival > begin) or finish > p.end):
                        break
                    timeline.append({"kind":"stop" if stop else "meal", "id":item,
                                     "location":location, "name": stop.name if stop else "Meal break",
                                     "arrival":arrival,"start":begin,"end":finish,
                                     "travel_minutes":leg})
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
            "evidence":"Schedule feasibility from supplied data; verify source accuracy independently."}
