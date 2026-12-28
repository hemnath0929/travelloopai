import base64
import json
from types import SimpleNamespace
from unittest.mock import MagicMock
from fastapi.testclient import TestClient
import pytest
from backend import main

A = "11111111-1111-4111-8111-111111111111"
B = "22222222-2222-4222-8222-222222222222"
client = TestClient(main.app)
sample = {"title":"Sample", "cities":"Ooty", "start_date":"2027-01-01","end_date":"2027-01-02"}
headers = {"Authorization": "Bearer verified-test-token"}

@pytest.fixture(autouse=True)
def isolated(monkeypatch):
    for name in ["SUPABASE_URL","SUPABASE_PUBLISHABLE_KEY","SUPABASE_ANON_KEY","SUPABASE_SERVICE_KEY","GEMINI_API_KEY","GEMINI_MODEL","GEOAPIFY_ENABLED","GEOAPIFY_API_KEY"]:
        monkeypatch.delenv(name, raising=False)
    main.app.dependency_overrides.clear()
    def deny_real(*args, **kwargs):
        raise AssertionError("No real Supabase calls in tests")
    monkeypatch.setattr(main, "create_client", deny_real)
    yield
    main.app.dependency_overrides.clear()

def context(rows=None):
    db = MagicMock()
    db.rpc.return_value.execute.return_value = SimpleNamespace(data=True)
    query = db.table.return_value
    query.select.return_value = query
    query.eq.return_value = query
    query.execute.return_value = SimpleNamespace(data=rows or [])
    query.order.return_value = query
    query.insert.return_value = query
    main.app.dependency_overrides[main.require_user] = lambda: main.UserContext(A, db)
    return db, query

@pytest.mark.parametrize("method,path,body",[
    ("GET","/trips",None),("GET","/trips/1",None),("POST","/create-trip",sample),
    ("PUT","/trips/1",{"budget":[]}),("POST","/generate-itinerary",{"prompt":"sample"}),
    ("GET","/places?city=Ooty",None),("POST","/ai/map-places",{"city":"Ooty","prompt":"cafes"}),
    ("POST","/route",[]),("GET","/next-stop?lat=1&lng=2&city=Ooty",None)])
def test_unauthenticated(method,path,body):
    assert client.request(method,path,json=body).status_code == 401

def test_reset_removed():
    assert client.post("/clear-db").status_code == 404
    assert "/clear-db" not in client.get("/openapi.json").json()["paths"]

def test_mock_login_denied():
    assert client.get("/trips",headers={"Authorization":"Bearer local-token-123"}).status_code == 401

def test_missing_configuration_fails_closed():
    assert client.get("/trips",headers=headers).status_code == 503

@pytest.mark.parametrize("key", ["sb_secret_test", "header."+base64.urlsafe_b64encode(json.dumps({"role":"service_role"}).encode()).decode().rstrip("=")+".signature"])
def test_privileged_key_rejected(monkeypatch,key):
    monkeypatch.setenv("SUPABASE_URL","https://unit-test.invalid")
    monkeypatch.setenv("SUPABASE_ANON_KEY",key)
    assert client.get("/trips",headers=headers).status_code == 503

def test_verified_token_binds_request_client(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL","https://unit-test.invalid")
    monkeypatch.setenv("SUPABASE_PUBLISHABLE_KEY","sb_publishable_fake")
    db=MagicMock()
    db.auth.get_user.return_value=SimpleNamespace(user=SimpleNamespace(id=A))
    monkeypatch.setattr(main,"create_client",lambda *_:db)
    ctx=main.require_user("Bearer example")
    assert ctx.user_id==A
    db.auth.get_user.assert_called_once_with("example")
    db.postgrest.auth.assert_called_once_with("example")

def test_invalid_token_denied(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL","https://unit-test.invalid")
    monkeypatch.setenv("SUPABASE_PUBLISHABLE_KEY","sb_publishable_fake")
    db=MagicMock()
    db.auth.get_user.side_effect=ValueError("expired")
    monkeypatch.setattr(main,"create_client",lambda *_:db)
    assert client.get("/trips",headers=headers).status_code==401
    db.table.assert_not_called()

def test_create_mismatch_denied():
    db,_=context()
    assert client.post("/create-trip",json={**sample,"user_id":B}).status_code==403
    db.table.assert_not_called()

def test_create_binds_verified_owner():
    db,q=context([{"id":8}])
    assert client.post("/create-trip",json=sample).json()["id"]==8
    assert q.insert.call_args.args[0]["user_id"]==A

def test_list_filters_owner():
    db,q=context([{"id":8,"user_id":A}])
    assert client.get("/trips").json()==[{"id":8,"user_id":A}]
    q.eq.assert_called_once_with("user_id",A)

def test_other_owner_or_missing_trip_never_read_children_or_mutate():
    db,q=context()
    assert client.get("/trips/99").status_code==404
    assert client.put("/trips/99",json={"checklist":[]}).status_code==404
    assert all(call.args==("trips",) for call in db.table.call_args_list)
    db.rpc.assert_not_called()
    q.delete.assert_not_called()

def test_own_update_atomic_rpc_only_and_omitted_groups_preserved():
    db,q=context([{"id":8,"user_id":A}])
    assert client.put("/trips/8",json={"checklist":[{"item":"Passport","done":True}]}).status_code==200
    db.rpc.assert_called_once_with("replace_owned_trip_details",{"p_trip_id":8,"p_details":{"checklist":[{"item":"Passport","done":True}]}})
    q.delete.assert_not_called()

def test_invalid_update_does_not_access_db():
    db,_=context([{"id":8,"user_id":A}])
    assert client.put("/trips/8",json={"budget":[{"category":"test","amount":-1}]}).status_code==422
    db.table.assert_not_called()

def test_db_failure_no_fake_success():
    db,q=context()
    q.execute.side_effect=RuntimeError("DB offline")
    assert client.get("/trips").status_code==503
    assert client.post("/create-trip",json=sample).status_code==503

def test_write_failure_no_fake_success():
    db,q=context([{"id":8,"user_id":A}])
    db.rpc.return_value.execute.side_effect=RuntimeError("DB offline")
    assert client.put("/trips/8",json={"budget":[]}).status_code==503

def test_planner_requires_authentication():
    assert client.post("/planner/day",json={}).status_code == 401

def test_no_fabricated_map_when_provider_unconfigured():
    context()
    assert client.get("/places?city=Ooty").status_code == 503
    assert client.post("/ai/map-places",json={"city":"Ooty","prompt":"cafes"}).status_code == 503
    assert client.get("/next-stop?lat=1&lng=2&city=Ooty").status_code == 503

def test_no_fake_itinerary_when_ai_unavailable(monkeypatch):
    context()
    assert client.post("/generate-itinerary",json={"prompt":"trip"}).status_code == 503

def test_trip_input_persistence():
    db,q=context([{"id":8}])
    body={**sample,"origin":"Coimbatore","transport_mode":"Bus","budget":12000,"adults":2,"children":1,"ai_prompt":"Quiet trip"}
    assert client.post("/create-trip",json=body).status_code==200
    saved=q.insert.call_args.args[0]
    assert {k:saved[k] for k in ("origin","transport_mode","total_budget","adults","children","ai_prompt")}=={
        "origin":"Coimbatore","transport_mode":"Bus","total_budget":12000,"adults":2,"children":1,"ai_prompt":"Quiet trip"}

@pytest.mark.parametrize("extra", [{"end_date":"2026-01-01"},{"adults":0},{"budget":-1},{"end_date":"2028-01-01"},{"title":" "}])
def test_invalid_trip_rejected(extra):
    db,_=context()
    assert client.post("/create-trip",json={**sample,**extra}).status_code==422
    db.table.assert_not_called()

actual={"client_id":"33333333-3333-4333-8333-333333333333","category":"Transport","amount":"600.25","currency":"INR","spent_on":"2027-01-01","description":"Bus"}

@pytest.mark.parametrize("method,path,body",[
    ("GET","/trips/8/actual-expenses",None),
    ("POST","/trips/8/actual-expenses",actual),
    ("DELETE","/trips/8/actual-expenses/1",None)])
def test_expense_auth(method,path,body):
    assert client.request(method,path,json=body).status_code==401

def test_actual_expense_owner_only():
    db,_=context()
    assert client.post("/trips/99/actual-expenses",json=actual).status_code==404
    assert [x.args for x in db.table.call_args_list]==[("trips",)]

def test_expense_is_idempotent_and_separate():
    db,q=context([{"id":8,"user_id":A}])
    assert client.post("/trips/8/actual-expenses",json=actual).status_code==200
    db.table.assert_called_with("actual_expenses")
    q.upsert.assert_called_once_with({"trip_id":8,**actual},on_conflict="trip_id,client_id",ignore_duplicates=True)
    assert all(x.args!=("expenses",) for x in db.table.call_args_list)

@pytest.mark.parametrize("changes",[{"amount":"-1"},{"amount":"1.001"},{"currency":"inr"},{"currency":"JPY","amount":"5.50"},{"category":" "}])
def test_invalid_actual_expense(changes):
    db,_=context([{"id":8,"user_id":A}])
    assert client.post("/trips/8/actual-expenses",json={**actual,**changes}).status_code==422
    db.table.assert_not_called()

def test_currency_persisted_as_selected():
    db,q=context([{"id":8}])
    assert client.post("/create-trip",json={**sample,"currency_code":"EUR"}).status_code==200
    assert q.insert.call_args.args[0]["currency_code"]=="EUR"

def test_route_rejects_invalid_coordinate_without_provider():
    context()
    assert client.post("/route",json={"points":[{"lat":100,"lng":20},{"lat":11,"lng":21}]}).status_code==422

def test_invalid_category_fails_validation():
    context()
    assert client.get("/places?city=Ooty&category=arbitrary").status_code==422

def test_ai_sdk_requires_explicit_model(monkeypatch):
    context()
    monkeypatch.setenv("GEMINI_API_KEY","test-key")
    monkeypatch.delenv("GEMINI_MODEL",raising=False)
    assert client.post("/generate-itinerary",json={"prompt":"Example"}).status_code==503

def test_ai_draft_validated_and_not_booking_claim(monkeypatch):
    context()
    monkeypatch.setattr(main,"generate_draft_text",lambda *_:json.dumps({
      "itinerary":[{"day":1,"activities":[{"time":"09:00 AM","name":"Example idea","cost":10}]}],
      "budget":[{"category":"Estimated","amount":10}],
      "checklist":[{"item":"Confirm ticket","done":True}]}))
    response=client.post("/generate-itinerary",json={"prompt":"Example"})
    assert response.status_code==200
    result=response.json()["data"]
    assert result["verification"]=="unverified_draft" and result["checklist"][0]["done"] is False

def test_authenticated_places_returns_only_provider_result(monkeypatch):
    from backend.geo_provider import Geoapify
    import httpx
    context()
    def handler(request):
        if request.url.path.endswith("/geocode/search"):
            return httpx.Response(200,json={"results":[{"place_id":"test","formatted":"Fixture Town","lat":10,"lon":20,"rank":{"confidence":.99}}]})
        return httpx.Response(200,json={"features":[{"geometry":{"type":"Point","coordinates":[20.1,10.1]},"properties":{"place_id":"fixture","name":"Sample Gallery"}}]})
    monkeypatch.setattr(main.Geoapify,"configured",classmethod(lambda cls:Geoapify("fixture-key",httpx.MockTransport(handler))))
    response=client.get("/places?city=Fixture&category=sights")
    assert response.status_code==200
    assert response.json()["places"][0]["name"]=="Sample Gallery"
    assert response.json()["places"][0]["opening_hours"] is None

def test_authenticated_route_returns_provider_time(monkeypatch):
    from backend.geo_provider import Geoapify
    import httpx
    context()
    route={"features":[{"properties":{"time":540,"distance":2400},"geometry":{"type":"LineString","coordinates":[[20,10],[21,11]]}}]}
    monkeypatch.setattr(main.Geoapify,"configured",classmethod(lambda cls:Geoapify("fixture-key",httpx.MockTransport(lambda req:httpx.Response(200,json=route)))))
    response=client.post("/route",json={"points":[{"lat":10,"lng":20},{"lat":11,"lng":21}],"mode":"walk"})
    assert response.status_code==200 and response.json()["duration_seconds"]==540

def saved_fixture():
    return {"plan":{"plan_date":"2027-01-01","timezone":"Asia/Kolkata","hub_name":"Station","hub":"hub","start":540,"end":750,
      "stops":[{"id":"a","name":"Gallery","duration":45,"availability":"confirmed","opens":540,"closes":660,"source":"Fixture","checked_on":"2026-01-01","last_admission":630}],
      "legs":[{"start":a,"end":b,"minutes":20,"source":"Fixture","checked_on":"2026-01-01"} for a,b in [("hub","a"),("a","hub")]]},"completed":["a"]}

def test_day_plan_auth_and_owner():
    endpoint="/trips/8/day-plans/2027-01-01"
    assert client.get(endpoint).status_code==401
    assert client.put(endpoint,json=saved_fixture()).status_code==401
    db,q=context()
    assert client.get(endpoint).status_code==404
    assert client.put(endpoint,json=saved_fixture()).status_code==404
    assert all(c.args==("trips",) for c in db.table.call_args_list)
    q.upsert.assert_not_called()

def test_day_plan_date_bound_and_match():
    db,q=context([sample])
    assert client.put("/trips/8/day-plans/2027-01-03",json=saved_fixture()).status_code==422
    assert client.put("/trips/8/day-plans/2027-01-02",json=saved_fixture()).status_code==422
    q.upsert.assert_not_called()

def test_save_day_computes_result_and_persists_progress():
    db,q=context([sample])
    body=saved_fixture()
    body["result"]={"return_at":0}
    response=client.put("/trips/8/day-plans/2027-01-01",json=body)
    assert response.status_code==200
    assert response.json()["result"]["return_at"]==625
    stored=q.upsert.call_args.args[0]
    assert stored["completed"]==["a"] and stored["trip_id"]==8
    assert "result" not in stored
    assert q.upsert.call_args.kwargs["on_conflict"]=="trip_id,plan_date"

def test_load_day_recalculates():
    db,q=context()
    q.execute.side_effect=[SimpleNamespace(data=[sample]),SimpleNamespace(data=[saved_fixture()])]
    result=client.get("/trips/8/day-plans/2027-01-01")
    assert result.status_code==200
    assert result.json()["result"]["return_at"]==625
    assert result.json()["saved"]["completed"]==["a"]

def test_route_matrix_requires_authenticated_configured_service():
    body={"points":[{"id":"hub","lat":10,"lng":20},{"id":"a","lat":11,"lng":21}]}
    assert client.post("/route-matrix",json=body).status_code==401
    context()
    assert client.post("/route-matrix",json=body).status_code==503

@pytest.mark.parametrize("allowed,status", [(False,429),(None,503),("true",503)])
def test_geo_quota_fails_closed(monkeypatch, allowed, status):
    db,_ = context()
    db.rpc.return_value.execute.return_value = SimpleNamespace(data=allowed)
    provider = MagicMock()
    monkeypatch.setattr(main.Geoapify,"configured", lambda: provider)
    assert client.get("/places?city=Fixture").status_code == status
    db.rpc.assert_called_once_with("consume_geoapify_quota", {"p_kind":"places"})
    provider.places.assert_not_called()

def test_geo_quota_outage_never_calls_provider(monkeypatch):
    db,_ = context()
    db.rpc.return_value.execute.side_effect = RuntimeError("private error")
    provider = MagicMock()
    monkeypatch.setattr(main.Geoapify,"configured", lambda: provider)
    response = client.get("/places?city=Fixture")
    assert response.status_code == 503 and "private error" not in response.text
    provider.places.assert_not_called()
