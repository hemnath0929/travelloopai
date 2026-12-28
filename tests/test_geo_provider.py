"""All coordinates and responses below are fictional fixtures, never live API calls."""
from copy import deepcopy
import httpx
import pytest
from backend.geo_provider import Geoapify, ProviderError, RouteRequest
from backend import geo_provider

CITY={"results":[{"place_id":"fixture-city","formatted":"Fixture Town, Example Region, Test Country","lat":10,"lon":20,"rank":{"confidence":.99}}]}
def feature(pid,name,coords):
    return {"type":"Feature","geometry":{"type":"Point","coordinates":coords},"properties":{"place_id":pid,"name":name,"formatted":"Fictional source address"}}
PLACES={"features":[feature("p1","Gallery",[20.01,10.01]),feature("p2","Garden",[20.02,10.02]),feature("p1","Duplicate",[20.01,10.01]),feature("bad","Invalid",[200,10])]}
ROUTE={"features":[{"geometry":{"type":"MultiLineString","coordinates":[[[20.01,10.01],[20.02,10.02]]]},"properties":{"distance":2400,"time":540}}]}

@pytest.fixture(autouse=True)
def isolate():
    geo_provider._window.clear();geo_provider._matrix_window.clear()
    yield
    geo_provider._window.clear();geo_provider._matrix_window.clear()

def configured(geocode=CITY,places=PLACES,route=ROUTE,status=200):
    calls=[]
    def respond(request):
        assert request.url.host=="api.geoapify.com"
        assert request.url.params["apiKey"]=="fixture-key"
        calls.append((request.url.path,dict(request.url.params)))
        data={"/v1/geocode/search":geocode,"/v2/places":places,"/v1/routing":route}[request.url.path]
        return httpx.Response(status,json=data)
    return Geoapify("fixture-key",httpx.MockTransport(respond)),calls

def test_places_use_provider_coordinates_only():
    adapter,calls=configured()
    result=adapter.places("Fixture Town, Test Country","sights")
    assert [p["id"] for p in result["places"]]==["p1","p2"]
    assert result["places"][0]["lat"]==10.01 and result["places"][0]["lng"]==20.01
    assert all(x["opening_hours"] is None and x["price"] is None for x in result["places"])
    assert calls[1][1]["filter"]=="place:fixture-city"
    assert calls[1][1]["categories"]=="tourism.sights,tourism.attraction"
    assert result["attribution"]["provider"]=="Geoapify"

def test_empty_city_has_no_fallback():
    provider,calls=configured(geocode={"results":[]})
    with pytest.raises(ProviderError) as e: provider.places("Missing City","sights")
    assert e.value.status==404 and len(calls)==1

def test_ambiguous_city_requires_refinement():
    city=deepcopy(CITY)
    city["results"].append({**city["results"][0],"place_id":"other","rank":{"confidence":.98}})
    provider,calls=configured(geocode=city)
    with pytest.raises(ProviderError) as e:provider.places("Ambiguous","food")
    assert e.value.status==422 and len(calls)==1

def test_unconfident_city_requires_refinement():
    city=deepcopy(CITY);city["results"][0]["rank"]["confidence"]=.7
    provider,_=configured(geocode=city)
    with pytest.raises(ProviderError) as e:provider.places("Ambiguous","food")
    assert e.value.status==422

def test_empty_results_is_empty_not_random():
    provider,_=configured(places={"features":[]})
    assert provider.places("Fixture","parks")["places"]==[]

def test_route_units_and_coordinate_order():
    provider,calls=configured()
    result=provider.route(RouteRequest(points=[{"lat":10.01,"lng":20.01},{"lat":10.02,"lng":20.02}],mode="walk"))
    assert result["distance_m"]==2400 and result["duration_seconds"]==540
    assert calls[0][1]["waypoints"]=="10.01,20.01|10.02,20.02" and calls[0][1]["mode"]=="walk"
    assert result["geometry"]==ROUTE["features"][0]["geometry"]

@pytest.mark.parametrize("raw",[{"features":[]},{"features":[{"properties":{"distance":0,"time":0},"geometry":{"type":"LineString","coordinates":[[20,10],[21,11]]}}]},{"features":[{"properties":{"distance":2400,"time":540},"geometry":{"type":"LineString","coordinates":[[20,10],[200,11]]}}]}])
def test_invalid_route_fails_without_straight_line(raw):
    provider,_=configured(route=raw)
    with pytest.raises(ProviderError):provider.route(RouteRequest(points=[{"lat":10,"lng":20},{"lat":11,"lng":21}]))

def test_provider_error_does_not_expose_key():
    provider,_=configured(status=401)
    with pytest.raises(ProviderError) as e:provider.places("Fixture","food")
    assert "fixture-key" not in str(e.value) and e.value.status==503

def test_rate_limit_is_honored():
    provider,_=configured(status=429)
    with pytest.raises(ProviderError) as e:provider.places("Fixture","food")
    assert e.value.status==429

def test_provider_disabled_without_explicit_flag(monkeypatch):
    monkeypatch.delenv("GEOAPIFY_ENABLED",raising=False);monkeypatch.setenv("GEOAPIFY_API_KEY","fixture-key")
    with pytest.raises(ProviderError):Geoapify.configured()

def test_network_timeout_safe_error():
    def fail(request):raise httpx.ReadTimeout("secret URL omitted",request=request)
    provider=Geoapify("fixture-key",httpx.MockTransport(fail))
    with pytest.raises(ProviderError) as e:provider.places("Fixture","food")
    assert str(e.value)=="Location service is unavailable"

def test_bounded_rate_guard():
    provider,calls=configured();geo_provider._window[:]=[geo_provider.time.monotonic()]*30
    with pytest.raises(ProviderError) as e:provider.places("Fixture","food")
    assert e.value.status==429 and not calls

from backend.geo_provider import MatrixRequest

MATRIX_POINTS=[{"id":"hub","lat":10,"lng":20},{"id":"a","lat":10.01,"lng":20.01},{"id":"b","lat":10.02,"lng":20.02}]
def matrix_fixture():
    return {"sources_to_targets":[[
        {"source_index":i,"target_index":j,"time":None if (i,j)==(2,0) else 780 if (i,j)==(1,2) else 1260 if (i,j)==(2,1) else 601,
         "distance":None if (i,j)==(2,0) else 2000} for j in range(3)] for i in range(3)]}

def matrix_adapter(raw, monkeypatch):
    import json
    monkeypatch.setenv("GEOAPIFY_MATRIX_ENABLED","true")
    geo_provider._matrix_window.clear()
    calls=[]
    def respond(req):
        assert req.method=="POST" and req.url.path=="/v1/routematrix"
        body=json.loads(req.content)
        assert body["sources"]==body["targets"]==[{"location":[p["lng"],p["lat"]]} for p in MATRIX_POINTS]
        assert body["mode"]=="walk" and body["units"]=="metric"
        calls.append(body)
        return httpx.Response(200,json=raw)
    return Geoapify("fixture",httpx.MockTransport(respond)),calls

def test_matrix_direction_null_buffer_and_source(monkeypatch):
    provider,calls=matrix_adapter(matrix_fixture(),monkeypatch)
    data=provider.matrix(MatrixRequest(points=MATRIX_POINTS,mode="walk",buffer_minutes=2))
    legs={(l["start"],l["end"]):l for l in data["legs"]}
    assert legs["a","b"]["minutes"]==15 and legs["b","a"]["minutes"]==23
    assert legs["hub","a"]["minutes"]==13
    assert legs["a","b"]["matrix_evidence"]["duration_seconds"]==780
    assert data["missing"]==[{"start":"b","end":"hub"}] and ("b","hub") not in legs
    assert data["baseline_credits"]==9 and len(calls)==1

def test_matrix_disabled_and_bound(monkeypatch):
    from pydantic import ValidationError
    provider,calls=matrix_adapter(matrix_fixture(),monkeypatch)
    monkeypatch.setenv("GEOAPIFY_MATRIX_ENABLED","false")
    with pytest.raises(ProviderError):provider.matrix(MatrixRequest(points=MATRIX_POINTS,mode="walk"))
    assert not calls
    with pytest.raises(ValidationError):MatrixRequest(points=MATRIX_POINTS+[{"id":"c","lat":11,"lng":21}])
    with pytest.raises(ValidationError):MatrixRequest(points=[MATRIX_POINTS[0],MATRIX_POINTS[0]])

@pytest.mark.parametrize("bad",["shape","index","negative"])
def test_matrix_malformed_rejected(monkeypatch,bad):
    raw=matrix_fixture()
    if bad=="shape":raw["sources_to_targets"].pop()
    if bad=="index":raw["sources_to_targets"][0][1]["target_index"]=2
    if bad=="negative":raw["sources_to_targets"][0][1]["time"]=-1
    provider,_=matrix_adapter(raw,monkeypatch)
    with pytest.raises(ProviderError):provider.matrix(MatrixRequest(points=MATRIX_POINTS,mode="walk"))

def test_matrix_local_guard(monkeypatch):
    provider,calls=matrix_adapter(matrix_fixture(),monkeypatch)
    geo_provider._matrix_window[:]=[geo_provider.time.monotonic()]*4
    with pytest.raises(ProviderError) as e:provider.matrix(MatrixRequest(points=MATRIX_POINTS,mode="walk"))
    assert e.value.status==429 and not calls
