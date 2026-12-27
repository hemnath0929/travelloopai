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
