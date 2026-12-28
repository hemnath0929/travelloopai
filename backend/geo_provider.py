"""Geoapify adapter; only provider-returned positions and route measurements.

Source data may be incomplete or stale. No hours/prices are inferred.
No external calls are made without explicit server-side configuration.
"""
from datetime import datetime, timezone
from typing import Literal
import math
import logging
import os
import threading
import time
import httpx
from pydantic import BaseModel, Field, model_validator

logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)

ATTRIBUTION = {"provider":"Geoapify","provider_url":"https://www.geoapify.com/",
               "data_source":"OpenStreetMap contributors","data_url":"https://www.openstreetmap.org/copyright"}
CATEGORIES = {"sights":"tourism.sights,tourism.attraction","food":"catering.restaurant,catering.cafe",
              "hotel":"accommodation.hotel","parks":"leisure.park","museums":"entertainment.museum"}
Category = Literal["sights","food","hotel","parks","museums"]
Mode = Literal["drive","walk","bicycle"]

class ProviderError(Exception):
    """Only safe, fixed messages reach the API."""
    def __init__(self, message="Location service is unavailable", status=503):
        super().__init__(message)
        self.status = status

class Point(BaseModel):
    lat: float = Field(ge=-90, le=90, allow_inf_nan=False)
    lng: float = Field(ge=-180, le=180, allow_inf_nan=False)

class RouteRequest(BaseModel):
    points: list[Point] = Field(min_length=2,max_length=7)
    mode: Mode = "drive"

    @model_validator(mode="after")
    def no_duplicate_adjacent(self):
        if any(a == b for a,b in zip(self.points,self.points[1:])):
            raise ValueError("Adjacent route points must differ")
        return self

class NamedPoint(Point):
    id: str = Field(min_length=1,max_length=80)

class MatrixRequest(BaseModel):
    points: list[NamedPoint] = Field(min_length=2,max_length=3)
    mode: Mode = "drive"
    buffer_minutes: int = Field(default=5,ge=0,le=60)

    @model_validator(mode="after")
    def unique_points(self):
        if len({p.id for p in self.points}) != len(self.points) or len({(p.lat,p.lng) for p in self.points}) != len(self.points):
            raise ValueError("Locations and coordinates must be distinct")
        return self

class PlaceRequest(BaseModel):
    city: str = Field(min_length=2,max_length=200)
    category: Category = "sights"

def timestamp():
    return datetime.now(timezone.utc).isoformat()

def number(value):
    return isinstance(value,(int,float)) and not isinstance(value,bool) and math.isfinite(value)

def point(lon,lat):
    if not number(lon) or not number(lat) or not -180<=lon<=180 or not -90<=lat<=90:
        raise ValueError("Invalid provider coordinates")
    return {"lat":lat,"lng":lon}

# A bounded process-level guard against bursts. Production additionally needs a
# distributed request/quota limiter across all instances before public release.
_lock = threading.Lock()
_window = []
_matrix_window = []
def permit(matrix=False):
    now=time.monotonic()
    with _lock:
        _window[:] = [t for t in _window if now-t < 60]
        if len(_window)>=30:
            raise ProviderError("Location service rate limit reached. Retry later.",429)
        if matrix:
            _matrix_window[:] = [t for t in _matrix_window if now-t < 60]
            if len(_matrix_window)>=4:
                raise ProviderError("Route import limit reached. Retry later.",429)
            _matrix_window.append(now)
        _window.append(now)

class Geoapify:
    def __init__(self,key,transport=None):
        if not key:
            raise ProviderError("Place and route provider is not configured")
        self.key=key
        self.transport=transport

    @classmethod
    def configured(cls):
        if os.getenv("GEOAPIFY_ENABLED","").lower() != "true":
            raise ProviderError("Place and route provider is not configured")
        return cls(os.getenv("GEOAPIFY_API_KEY"))

    def fetch(self,path,params,body=None):
        if path not in {"/v1/geocode/search","/v2/places","/v1/routing","/v1/routematrix"}:
            raise ProviderError()
        matrix=path=="/v1/routematrix"
        permit(matrix=matrix)
        try:
            with httpx.Client(base_url="https://api.geoapify.com", timeout=httpx.Timeout(10,connect=4), follow_redirects=False,
                              transport=self.transport) as client:
                # Do not log URLs, raw responses, coordinates, or credentials.
                with client.stream("POST" if matrix else "GET",path,params={**params,"apiKey":self.key},**({"json":body} if matrix else {})) as response:
                    if response.status_code == 429:
                        raise ProviderError("Location service quota reached. Retry later.",429)
                    if response.status_code != 200:
                        raise ProviderError()
                    chunks=[]; length=0
                    for chunk in response.iter_bytes():
                        length += len(chunk)
                        if length > 2_000_000:
                            raise ProviderError()
                        chunks.append(chunk)
                import json
                data=json.loads(b"".join(chunks))
                if not isinstance(data,dict):
                    raise ProviderError()
                return data
        except ProviderError:
            raise
        except (httpx.HTTPError,ValueError,TypeError):
            raise ProviderError() from None

    def places(self,city,category):
        if not city.strip():
            raise ProviderError("Enter a specific city and region",422)
        geo=self.fetch("/v1/geocode/search",{"text":city.strip(),"type":"city","limit":3,"format":"json"})
        rows=geo.get("results")
        if not isinstance(rows,list) or not rows:
            raise ProviderError("No city match. Add state and country.",404)
        best=rows[0]
        try:
            if not isinstance(best,dict): raise ValueError()
            confidence=best.get("rank",{}).get("confidence")
            pid=best.get("place_id")
            label=best.get("formatted")
            center=point(best.get("lon"),best.get("lat"))
            if not number(confidence) or confidence < .8 or not isinstance(pid,str) or len(pid)>400 or not pid or not isinstance(label,str) or not label:
                raise ValueError()
            # Prevent confident but ambiguous city matches from silently choosing a region.
            if len(rows)>1 and isinstance(rows[1],dict):
                other=rows[1]
                score=other.get("rank",{}).get("confidence")
                if number(score) and score>=.8 and confidence-score<.03 and other.get("place_id")!=pid:
                    raise ValueError()
        except (ValueError,TypeError,AttributeError):
            raise ProviderError("City match is uncertain. Add state and country.",422) from None
        raw=self.fetch("/v2/places",{"categories":CATEGORIES[category],"filter":"place:"+pid,
                                   "bias":f"proximity:{center['lng']},{center['lat']}","limit":20})
        features=raw.get("features")
        if not isinstance(features,list):
            raise ProviderError()
        results=[]; seen=set()
        for f in features[:20]:
            try:
                props=f["properties"]; gid=props["place_id"]; name=props["name"]
                if not isinstance(gid,str) or not gid or len(gid)>400 or gid in seen or not isinstance(name,str) or not name.strip():
                    continue
                geometry=f["geometry"]
                if geometry.get("type")!="Point":continue
                coords=geometry["coordinates"]; pos=point(coords[0],coords[1])
                seen.add(gid)
                results.append({"id":gid,"name":name[:200],"address":str(props.get("formatted") or "")[:400],**pos,
                                "opening_hours":None,"price":None,"source":"Geoapify / OpenStreetMap",
                                "retrieved_at":timestamp()})
            except (KeyError,IndexError,ValueError,TypeError,AttributeError):
                continue
        return {"location":{"label":label[:300],**center},"places":results,"attribution":ATTRIBUTION,
                "evidence":"Provider-listed locations; operating hours and costs are not confirmed."}

    def route(self,request):
        raw=self.fetch("/v1/routing",{"waypoints":"|".join(f"{p.lat},{p.lng}" for p in request.points),
                                      "mode":request.mode,"format":"geojson","units":"metric"})
        features=raw.get("features")
        if not isinstance(features,list):
            raise ProviderError()
        if not features:
            raise ProviderError("No route available for these points and travel mode.",404)
        try:
            feature=features[0]
            props=feature["properties"]; shape=feature["geometry"]
            distance=props["distance"]; seconds=props["time"]
            if not number(distance) or not number(seconds) or distance<=0 or seconds<=0:
                raise ValueError()
            if shape["type"] not in {"LineString","MultiLineString"}:
                raise ValueError()
            lines=[shape["coordinates"]] if shape["type"]=="LineString" else shape["coordinates"]
            if not isinstance(lines,list) or not lines or sum(len(line) for line in lines)>30000:
                raise ValueError()
            for line in lines:
                if len(line)<2: raise ValueError()
                for coord in line:
                    if len(coord)!=2: raise ValueError()
                    point(*coord)
            return {"distance_m":distance,"duration_seconds":seconds,"mode":request.mode,
                    "geometry":shape,"retrieved_at":timestamp(),"attribution":ATTRIBUTION,
                    "evidence":"Provider route estimate, not live traffic or a guaranteed arrival time."}
        except (KeyError,IndexError,ValueError,TypeError,AttributeError):
            raise ProviderError() from None

    def matrix(self,request):
        # Explicit small import only; a separate flag protects provider quota.
        if os.getenv("GEOAPIFY_MATRIX_ENABLED","").lower() != "true":
            raise ProviderError("Route import is not enabled")
        points=[{"location":[p.lng,p.lat]} for p in request.points]
        raw=self.fetch("/v1/routematrix",{},{"mode":request.mode,"sources":points,"targets":points,"units":"metric"})
        cells=raw.get("sources_to_targets")
        n=len(points)
        if not isinstance(cells,list) or len(cells)!=n or any(not isinstance(row,list) or len(row)!=n for row in cells):
            raise ProviderError()
        legs=[]; missing=[]; retrieved=timestamp()
        for i,row in enumerate(cells):
            for j,cell in enumerate(row):
                if i==j: continue
                a,b=request.points[i],request.points[j]
                pair={"start":a.id,"end":b.id}
                if cell is None:
                    missing.append(pair); continue
                if not isinstance(cell,dict) or cell.get("source_index")!=i or cell.get("target_index")!=j:
                    raise ProviderError()
                seconds,distance=cell.get("time"),cell.get("distance")
                if seconds is None or distance is None:
                    missing.append(pair); continue
                if not number(seconds) or not number(distance) or seconds<=0 or distance<=0:
                    raise ProviderError()
                minutes=math.ceil(seconds/60)+request.buffer_minutes
                if minutes>1440:
                    missing.append(pair); continue
                legs.append({**pair,"minutes":minutes,"source":"Geoapify route matrix estimate",
                    "checked_on":retrieved[:10],"matrix_evidence":{"provider":"Geoapify","mode":request.mode,
                        "retrieved_at":retrieved,"duration_seconds":seconds,"distance_m":distance,
                        "buffer_minutes":request.buffer_minutes,"from_point":{"lat":a.lat,"lng":a.lng},
                        "to_point":{"lat":b.lat,"lng":b.lng}}})
        return {"legs":legs,"missing":missing,"baseline_credits":n*n,"attribution":ATTRIBUTION,
                "evidence":"Directional estimates with user buffer; not live traffic or guaranteed arrival."}
