from copy import deepcopy
import pytest
from pydantic import ValidationError
from backend.planner import DayPlan, plan_day

FIXTURE = {
    "start":540, "end":750, "hub":"hub",
    "stops":[
        {"id":"a","name":"Gallery","duration":45,"availability":"confirmed","opens":540,"closes":660,"source":"fictional test catalog"},
        {"id":"b","name":"Garden","duration":60,"availability":"confirmed","opens":630,"closes":750,"source":"fictional test catalog"},
        {"id":"c","name":"Museum","duration":30,"availability":"closed"},
        {"id":"d","name":"Viewpoint","duration":30,"availability":"unknown"}
    ],
    "legs":[{"start":a,"end":b,"minutes":m,"source":"fictional travel table"} for a,b,m in [
        ("hub","a",20),("a","b",25),("b","hub",20),("b","a",25)]],
    "meal":{"location":"b","start":690,"end":720}
}

def test_complete_day():
    p=plan_day(DayPlan(**FIXTURE))
    assert p["feasible"] and p["return_at"] == 740
    assert [(x["kind"],x["start"],x["end"]) for x in p["timeline"]] == [
        ("stop",560,605),("stop",630,690),("meal",690,720)]
    assert {r["id"]:r["reason"] for r in p["excluded"]} == {
        "c":"Closed on selected date","d":"Opening hours not confirmed"}

def test_missing_leg_is_not_zero():
    data=deepcopy(FIXTURE)
    data["legs"]=[x for x in data["legs"] if (x["start"],x["end"]) != ("a","b")]
    assert not plan_day(DayPlan(**data))["feasible"]

def test_return_buffer_rejects():
    assert not plan_day(DayPlan(**{**FIXTURE,"return_buffer":15}))["feasible"]

def test_unverified_hours_cannot_be_confirmed():
    data=deepcopy(FIXTURE)
    data["stops"][0].pop("source")
    with pytest.raises(ValidationError): DayPlan(**data)

def test_overlapping_day_rejected():
    with pytest.raises(ValidationError): DayPlan(**{**FIXTURE,"end":540})

def test_duplicate_leg_rejected():
    with pytest.raises(ValidationError): DayPlan(**{**FIXTURE,"legs":FIXTURE["legs"]+[FIXTURE["legs"][0]]})

def test_closed_stops_not_scheduled():
    data=deepcopy(FIXTURE); data["stops"][0]["availability"]="closed"
    assert "a" not in [i["id"] for i in plan_day(DayPlan(**data))["timeline"]]

def test_no_stops_returns_to_hub():
    assert plan_day(DayPlan(start=540,end=750,hub="hub",stops=[],legs=[]))["return_at"]==540

from backend.planner import DatedDayPlan, SavedDayPlan

def dated():
    p=deepcopy(FIXTURE)
    p.update(plan_date="2027-01-01", timezone="Asia/Kolkata", hub_name="Example hub")
    for stop in p["stops"]:
        if stop["availability"] != "unknown":
            stop.update(source="Fixture hours for selected date", checked_on="2026-01-01")
    for leg in p["legs"]:
        leg["checked_on"]="2026-01-01"
    return p

def test_last_admission_separate_from_closing():
    p=dated()
    p.update(start=1020, end=1200, meal=None)
    p["stops"]=[dict(id="m",name="Museum",duration=45,availability="confirmed",opens=540,closes=1110,last_admission=1020,source="Fixture",checked_on="2026-01-01")]
    p["legs"]=[dict(start=a,end=b,minutes=20,source="Fixture",checked_on="2026-01-01") for a,b in [("hub","m"),("m","hub")]]
    assert not plan_day(DatedDayPlan(**p))["timeline"]
    p["start"]=970
    assert plan_day(DatedDayPlan(**p))["timeline"][0]["start"]==990

@pytest.mark.parametrize("field,value",[("timezone","Not/AZone"),("timezone",""),("plan_date","2025-01-01")])
def test_dated_constraints(field,value):
    with pytest.raises(ValidationError): DatedDayPlan(**{**dated(),field:value})

def test_date_evidence_and_progress():
    p=dated()
    assert "c" not in [x["id"] for x in plan_day(DatedDayPlan(**p))["timeline"]]
    assert SavedDayPlan(plan=p,completed=["a"]).completed==["a"]
    with pytest.raises(ValidationError): SavedDayPlan(plan=p,completed=["c"])
    with pytest.raises(ValidationError): SavedDayPlan(plan=p,completed=["a","a"])
    p["stops"][0]["checked_on"]=None
    with pytest.raises(ValidationError): DatedDayPlan(**p)

def test_matrix_leg_saved_and_rounded_buffer_matches():
    p=dated()
    leg=p["legs"][0]
    leg.update(source="Geoapify route matrix estimate",minutes=20,matrix_evidence={
        "provider":"Geoapify","mode":"walk","retrieved_at":"2026-01-01T12:00:00Z","duration_seconds":901,
        "distance_m":2000,"buffer_minutes":4,"from_point":{"lat":10,"lng":20},"to_point":{"lat":10.01,"lng":20.01}})
    plan=DatedDayPlan(**p)
    assert plan.legs[0].matrix_evidence.duration_seconds==901
    assert plan_day(plan)["timeline"][0]["travel_source"]=="Geoapify route matrix estimate"
    leg["minutes"]=19
    with pytest.raises(ValidationError):DatedDayPlan(**p)


def freeze_evidence_clock(monkeypatch, instant):
    from datetime import datetime
    import backend.planner as planner

    frozen = datetime.fromisoformat(instant)
    class FrozenDatetime(datetime):
        @classmethod
        def now(cls, tz=None):
            assert tz is not None, "Evidence validation must use an explicit timezone"
            return frozen.astimezone(tz)
    monkeypatch.setattr(planner, "datetime", FrozenDatetime)


@pytest.mark.parametrize("zone,instant,local_day,future_day", [
    ("Asia/Kolkata", "2026-12-28T18:45:00+00:00", "2026-12-29", "2026-12-30"),
    ("America/Los_Angeles", "2026-12-29T00:15:00+00:00", "2026-12-28", "2026-12-29"),
])
def test_manual_evidence_uses_destination_calendar(monkeypatch, zone, instant, local_day, future_day):
    freeze_evidence_clock(monkeypatch, instant)
    p = dated()
    p.update(timezone=zone, plan_date="2026-12-30", hub_name="Example hub")
    p["stops"][0]["checked_on"] = local_day
    p["legs"][0]["checked_on"] = local_day
    DatedDayPlan(**p)
    for group in ("stops", "legs"):
        invalid = deepcopy(p)
        invalid[group][0]["checked_on"] = future_day
        with pytest.raises(ValidationError):
            DatedDayPlan(**invalid)


def test_manual_evidence_cannot_postdate_plan(monkeypatch):
    freeze_evidence_clock(monkeypatch, "2026-12-28T18:45:00+00:00")
    p = dated()
    p["plan_date"] = "2026-12-28"
    for group in ("stops", "legs"):
        invalid = deepcopy(p)
        invalid[group][0]["checked_on"] = "2026-12-29"
        with pytest.raises(ValidationError):
            DatedDayPlan(**invalid)


def test_existing_matrix_evidence_preserves_utc_date(monkeypatch):
    freeze_evidence_clock(monkeypatch, "2026-12-28T18:45:00+00:00")
    p = dated()
    p["plan_date"] = "2026-12-29"
    leg = p["legs"][0]
    leg.update(source="Geoapify route matrix estimate", minutes=20,
               checked_on="2026-12-28", matrix_evidence={
        "provider": "Geoapify", "mode": "walk",
        "retrieved_at": "2026-12-28T18:40:00Z", "duration_seconds": 901,
        "distance_m": 2000, "buffer_minutes": 4,
        "from_point": {"lat": 10, "lng": 20}, "to_point": {"lat": 10.01, "lng": 20.01}})
    saved = SavedDayPlan(plan=p, completed=["a"])
    reloaded = SavedDayPlan.model_validate_json(saved.model_dump_json())
    assert str(reloaded.plan.legs[0].checked_on) == "2026-12-28"
    assert reloaded.plan.legs[0].matrix_evidence == saved.plan.legs[0].matrix_evidence
    leg["checked_on"] = "2026-12-29"  # Do not rewrite provider UTC provenance.
    with pytest.raises(ValidationError):
        DatedDayPlan(**p)
