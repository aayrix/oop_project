#!/usr/bin/env python3
"""SmartRide demo server: static web app + SQLite JSON API."""
from __future__ import annotations
import hashlib
import hmac
import json
import math
import os
import secrets
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
DB = ROOT / "smartride.sqlite3"
PORT = int(os.environ.get("SMARTRIDE_PORT", "8000"))
LOCATIONS = [
    "University of Peshawar", "University Town", "Hayatabad Phase 3", "Saddar Bazaar",
    "Qissa Khwani Bazaar", "Karkhano Market", "Bacha Khan International Airport",
    "Lady Reading Hospital", "Board Bazaar", "Peshawar Railway Station"
]
DRIVERS = [
    (101,"Zubair Khan","+923001234567","Peshawar","Car","LEA-789",4.9,128,84650,1,60,34.0073,71.5250,-20,"driver@101"),
    (102,"Saad Ali","+923011112233","Peshawar","Bike","LHR-456",4.8,96,38200,1,25,34.0121,71.5351,15,"driver@102"),
    (103,"Ahmed Raza","+923321234567","Peshawar","Car","KHI-321",4.7,82,57900,1,80,33.9988,71.5082,-45,"driver@103"),
    (104,"Bilal Mehmood","+923451234567","Peshawar","Rickshaw","ISB-654",4.6,64,29900,0,20,34.0200,71.5455,10,"driver@104"),
]
EXTRA_DRIVER_NAMES = [
    "Hassan Shah", "Usman Khan", "Ibrahim Ali", "Hamza Noor", "Danish Iqbal", "Adeel Khan", "Waqas Ahmad", "Fahad Malik", "Kashif Afridi", "Noman Raza",
    "Samiullah Khan", "Shahid Mehmood", "Junaid Akbar", "Arsalan Yousaf", "Rizwan Ullah", "Muneeb Shah", "Asad Hayat", "Farhan Aziz", "Bilal Ahmad", "Imran Safi",
    "Shoaib Khan", "Zeeshan Ali", "Naveed Akhtar", "Sajjad Hussain", "Tariq Mehmood", "Abdullah Khan", "Salman Rafiq", "Ahsan Gul", "Mubashir Shah", "Sohail Anwar",
    "Adnan Younas", "Rehan Khan", "Naeem Ullah", "Zubair Ahmad", "Khalid Mehmood", "Faisal Khan", "Nisar Ahmad", "Shahab Khan", "Arif Hussain", "Ammar Malik",
    "Azhar Ali", "Iftikhar Ahmad", "Owais Khan", "Kamran Afridi", "Muzammil Shah", "Ilyas Khan"
]
def all_demo_drivers():
    rows=list(DRIVERS)
    center_lat,center_lng=34.008,71.525
    vehicles=("Car","Bike","Rickshaw")
    radii=(1.0,3.0,5.0,7.0,9.0)
    for i,name in enumerate(EXTRA_DRIVER_NAMES):
        ring=i%5; slot=i//5; angle=(slot*2*3.14159265/10)+(ring*.17)
        radius=radii[ring]
        lat=center_lat+(radius*.00899*__import__('math').cos(angle))
        lng=center_lng+(radius*.01082*__import__('math').sin(angle))
        vehicle=vehicles[i%3]
        rows.append((105+i,name,f"+92300{1000000+i:07d}","Peshawar",vehicle,f"DMO-{100+i}",round(4.55+(i%5)*.08,2),25+i*2,15000+i*875,1 if i%9 else 0,35,lat,lng,((i%9)-4)*10,f"driver@{105+i}"))
    return rows

def connect():
    db = sqlite3.connect(DB)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    return db

@contextmanager
def database():
    db = connect()
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()

def password_hash(password: str, salt: bytes | None = None) -> str:
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 180_000)
    return salt.hex() + ":" + digest.hex()

def password_matches(password: str, stored: str) -> bool:
    try:
        salt_hex, digest_hex = stored.split(":", 1)
        return hmac.compare_digest(password_hash(password, bytes.fromhex(salt_hex)).split(":", 1)[1], digest_hex)
    except (ValueError, TypeError):
        return False

def init_db():
    with database() as db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS users (
          id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
          email TEXT NOT NULL COLLATE NOCASE UNIQUE, phone TEXT NOT NULL,
          city TEXT NOT NULL, password_hash TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS admins (
          id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
          email TEXT NOT NULL COLLATE NOCASE UNIQUE, password_hash TEXT NOT NULL,
          session_token TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS drivers (
          id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL, city TEXT NOT NULL,
          vehicle TEXT NOT NULL CHECK(vehicle IN ('Bike','Car','Rickshaw')), plate TEXT NOT NULL,
          rating REAL NOT NULL DEFAULT 5, rides INTEGER NOT NULL DEFAULT 0,
          earned REAL NOT NULL DEFAULT 0, available INTEGER NOT NULL DEFAULT 1,
          max_distance REAL NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL,
          offer_adjustment REAL NOT NULL DEFAULT 0, password_hash TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS rides (
          id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id),
          driver_id INTEGER NOT NULL REFERENCES drivers(id), pickup TEXT NOT NULL, dropoff TEXT NOT NULL,
          distance REAL NOT NULL, vehicle TEXT NOT NULL, fare REAL NOT NULL,
          pickup_lat REAL, pickup_lng REAL, dropoff_lat REAL, dropoff_lng REAL,
          status TEXT NOT NULL DEFAULT 'Completed', arrival_at TEXT, arrival_minutes INTEGER,
          trip_minutes INTEGER, trip_started_at TEXT, trip_ends_at TEXT,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS rides_user_idx ON rides(user_id, id);
        CREATE INDEX IF NOT EXISTS rides_driver_idx ON rides(driver_id, id);
        CREATE TABLE IF NOT EXISTS ride_requests (
          id INTEGER PRIMARY KEY AUTOINCREMENT, driver_id INTEGER NOT NULL REFERENCES drivers(id),
          passenger_name TEXT NOT NULL, pickup TEXT NOT NULL, dropoff TEXT NOT NULL,
          distance REAL NOT NULL, offer REAL NOT NULL, status TEXT NOT NULL DEFAULT 'Pending',
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS requests_driver_idx ON ride_requests(driver_id,status,id);
        CREATE TABLE IF NOT EXISTS driver_reports (
          id INTEGER PRIMARY KEY AUTOINCREMENT, driver_id INTEGER NOT NULL REFERENCES drivers(id),
          user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          reporter_name TEXT NOT NULL, category TEXT NOT NULL, details TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'Open' CHECK(status IN ('Open','Reviewed','Resolved')),
          admin_note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS reports_driver_idx ON driver_reports(driver_id,status,id);
        """)
        driver_columns={row[1] for row in db.execute("PRAGMA table_info(drivers)")}
        migrate_driver_locations="lat" not in driver_columns
        for name, declaration in (("lat","REAL NOT NULL DEFAULT 34.008"),("lng","REAL NOT NULL DEFAULT 71.525"),("offer_adjustment","REAL NOT NULL DEFAULT 0")):
            if name not in driver_columns: db.execute(f"ALTER TABLE drivers ADD COLUMN {name} {declaration}")
        ride_columns={row[1] for row in db.execute("PRAGMA table_info(rides)")}
        for name, declaration in (("pickup_lat","REAL"),("pickup_lng","REAL"),("dropoff_lat","REAL"),("dropoff_lng","REAL"),("arrival_at","TEXT"),("arrival_minutes","INTEGER"),("trip_minutes","INTEGER"),("trip_started_at","TEXT"),("trip_ends_at","TEXT")):
            if name not in ride_columns: db.execute(f"ALTER TABLE rides ADD COLUMN {name} {declaration}")
        db.execute("CREATE UNIQUE INDEX IF NOT EXISTS one_active_ride_per_user ON rides(user_id) WHERE status IN ('Active','Arrived','In Progress')")
        demos=all_demo_drivers()
        if db.execute("SELECT COUNT(*) FROM drivers").fetchone()[0] == 0:
            for d in demos:
                db.execute("INSERT INTO drivers(id,name,phone,city,vehicle,plate,rating,rides,earned,available,max_distance,lat,lng,offer_adjustment,password_hash) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (*d[:13], d[13], password_hash(d[14])))
        elif migrate_driver_locations:
            # Upgrade databases created before map coordinates and demo fare offers existed.
            for d in DRIVERS:
                db.execute("UPDATE drivers SET lat=?,lng=?,offer_adjustment=? WHERE id=?",(d[11],d[12],d[13],d[0]))
        # Add any missing sample fleet members without resetting edited/offline drivers.
        for d in demos:
            if db.execute("SELECT 1 FROM drivers WHERE id=?",(d[0],)).fetchone() is None:
                db.execute("INSERT INTO drivers(id,name,phone,city,vehicle,plate,rating,rides,earned,available,max_distance,lat,lng,offer_adjustment,password_hash) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (*d[:13],d[13],password_hash(d[14])))
        if db.execute("SELECT COUNT(*) FROM ride_requests").fetchone()[0] == 0:
            names=("Ayesha Khan","Maryam Ali","Hamza Noor","Sana Shah","Haris Ahmed","Fatima Gul")
            pairs=(("University of Peshawar","Saddar Bazaar",7.8),("Hayatabad Phase 3","Bacha Khan International Airport",9.4),("Board Bazaar","Qissa Khwani Bazaar",6.2))
            for index,driver in enumerate(db.execute("SELECT id,vehicle FROM drivers ORDER BY id")):
                for j,(pickup,dropoff,km) in enumerate(pairs):
                    base={"Bike":34,"Car":58,"Rickshaw":42}[driver["vehicle"]]
                    offer=round(km*base+({"Bike":20,"Car":35,"Rickshaw":25}[driver["vehicle"]]))
                    db.execute("INSERT INTO ride_requests(driver_id,passenger_name,pickup,dropoff,distance,offer) VALUES(?,?,?,?,?,?)",
                        (driver["id"],names[(index+j)%len(names)],pickup,dropoff,km,offer))
        admin_email="p250714@pwr.nu.edu.pk"
        admin_password=os.environ.get("SMARTRIDE_ADMIN_PASSWORD","Salman123")
        if db.execute("SELECT 1 FROM admins WHERE email=? COLLATE NOCASE",(admin_email,)).fetchone() is None:
            db.execute("INSERT INTO admins(name,email,password_hash) VALUES(?,?,?)",("Salman (Admin)",admin_email,password_hash(admin_password)))
        if db.execute("SELECT COUNT(*) FROM driver_reports").fetchone()[0] == 0:
            sample_reports=[
                (103,"Ayesha Khan","Overcharging","Requested extra fare above the confirmed app estimate near Saddar Bazaar.","Open",""),
                (104,"Hamza Noor","Late arrival","Arrived 15 minutes after the expected pickup time.","Open",""),
                (102,"Sana Shah","Vehicle condition","Helmet strap was loose during the bike ride.","Reviewed","Driver reminded to inspect safety gear."),
                (108,"Haris Ahmed","Rude behavior","Passenger reported impolite tone at University Town pickup.","Resolved","Warning issued to driver."),
            ]
            for did,rname,cat,det,st,note in sample_reports:
                if db.execute("SELECT 1 FROM drivers WHERE id=?",(did,)).fetchone():
                    db.execute("INSERT INTO driver_reports(driver_id,reporter_name,category,details,status,admin_note) VALUES(?,?,?,?,?,?)",(did,rname,cat,det,st,note))

def public_user(row):
    return {"id":row["id"],"name":row["name"],"email":row["email"],"phone":row["phone"],"city":row["city"],"createdAt":row["created_at"]}
def public_admin(row):
    return {"id":row["id"],"name":row["name"],"email":row["email"]}
def public_driver(row):
    return {"id":row["id"],"name":row["name"],"phone":row["phone"],"city":row["city"],"vehicle":row["vehicle"],"plate":row["plate"],"rating":row["rating"],"rides":row["rides"],"earned":row["earned"],"available":bool(row["available"]),"maxDistance":row["max_distance"],"lat":row["lat"],"lng":row["lng"],"offerAdjustment":row["offer_adjustment"]}
def public_ride(row):
    return {"id":row["id"],"userId":row["user_id"],"driverId":row["driver_id"],"pickup":row["pickup"],"dropoff":row["dropoff"],"distance":row["distance"],"vehicle":row["vehicle"],"fare":row["fare"],"pickupLat":row["pickup_lat"],"pickupLng":row["pickup_lng"],"dropoffLat":row["dropoff_lat"],"dropoffLng":row["dropoff_lng"],"date":row["created_at"],"status":row["status"],"arrivalAt":row["arrival_at"],"etaMinutes":row["arrival_minutes"],"tripMinutes":row["trip_minutes"],"tripStartedAt":row["trip_started_at"],"tripEndsAt":row["trip_ends_at"]}
def public_request(row):
    return {"id":row["id"],"driverId":row["driver_id"],"passenger":row["passenger_name"],"pickup":row["pickup"],"dropoff":row["dropoff"],"distance":row["distance"],"offer":row["offer"],"status":row["status"],"date":row["created_at"]}
def public_report(row):
    return {"id":row["id"],"driverId":row["driver_id"],"userId":row["user_id"],"reporterName":row["reporter_name"],"category":row["category"],"details":row["details"],"status":row["status"],"adminNote":row["admin_note"],"date":row["created_at"]}

def require_admin(db, data):
    try: aid=int(data.get("adminId",0))
    except (ValueError,TypeError): aid=0
    token=str(data.get("adminToken","")).strip()
    if not aid or not token: return None
    row=db.execute("SELECT * FROM admins WHERE id=?",(aid,)).fetchone()
    if not row or not row["session_token"] or not hmac.compare_digest(row["session_token"],token): return None
    return row

class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(WEB), **kwargs)
    def log_message(self, fmt, *args):
        print("[%s] %s" % (self.log_date_time_string(), fmt % args))
    def send_json(self, data, status=200):
        body=json.dumps(data).encode()
        self.send_response(status); self.send_header("Content-Type","application/json; charset=utf-8")
        self.send_header("Content-Length",str(len(body))); self.send_header("Cache-Control","no-store"); self.end_headers(); self.wfile.write(body)
    def body_json(self):
        length=min(int(self.headers.get("Content-Length",0)), 100_000)
        try: return json.loads(self.rfile.read(length) or b"{}")
        except (ValueError, UnicodeDecodeError): raise ValueError("Invalid JSON request.")
    def api(self):
        path=urlparse(self.path).path
        if self.command == "GET" and path == "/api/bootstrap":
            with database() as db:
                users=[public_user(r) for r in db.execute("SELECT * FROM users ORDER BY id DESC")]
                drivers=[public_driver(r) for r in db.execute("SELECT * FROM drivers ORDER BY id")]
                rides=[public_ride(r) for r in db.execute("SELECT * FROM rides ORDER BY id")]
                requests=[public_request(r) for r in db.execute("SELECT * FROM ride_requests ORDER BY id DESC")]
                reports=[public_report(r) for r in db.execute("SELECT * FROM driver_reports ORDER BY id DESC")]
            return self.send_json({"users":users,"drivers":drivers,"rides":rides,"requests":requests,"reports":reports,"locations":LOCATIONS})
        if self.command != "POST": return self.send_json({"error":"Endpoint not found."},404)
        data=self.body_json()
        if path == "/api/register":
            name=str(data.get("name","")).strip(); email=str(data.get("email","")).strip().lower()
            phone=str(data.get("phone","")).strip(); city=str(data.get("city","")).strip(); password=str(data.get("password", ""))
            if len(name)<2 or "@" not in email or len(password)<8 or len(phone)<8 or not city:
                return self.send_json({"error":"Enter a valid name, email, phone, city, and password of at least 8 characters."},400)
            try:
                with database() as db:
                    if db.execute("SELECT 1 FROM admins WHERE email=? COLLATE NOCASE",(email,)).fetchone():
                        return self.send_json({"error":"An account already uses this email."},409)
                    cur=db.execute("INSERT INTO users(name,email,phone,city,password_hash) VALUES(?,?,?,?,?)",(name,email,phone,city,password_hash(password)))
                    row=db.execute("SELECT * FROM users WHERE id=?",(cur.lastrowid,)).fetchone()
                return self.send_json({"user":public_user(row)},201)
            except sqlite3.IntegrityError: return self.send_json({"error":"An account already uses this email."},409)
        if path == "/api/login/passenger":
            email=str(data.get("email","")).strip(); password=str(data.get("password",""))
            with database() as db:
                row=db.execute("SELECT * FROM users WHERE email=? COLLATE NOCASE",(email,)).fetchone()
                if row and password_matches(password,row["password_hash"]):
                    return self.send_json({"user":public_user(row)})
                admin_row=db.execute("SELECT * FROM admins WHERE email=? COLLATE NOCASE",(email,)).fetchone()
                if admin_row and password_matches(password,admin_row["password_hash"]):
                    token=secrets.token_hex(24)
                    db.execute("UPDATE admins SET session_token=? WHERE id=?",(token,admin_row["id"]))
                    return self.send_json({"admin":public_admin(admin_row),"adminToken":token})
            return self.send_json({"error":"Email or password did not match."},401)
        if path == "/api/login/driver":
            try: did=int(data.get("id",0))
            except (ValueError,TypeError): did=0
            with database() as db: row=db.execute("SELECT * FROM drivers WHERE id=?",(did,)).fetchone()
            if not row or not password_matches(str(data.get("password","")),row["password_hash"]): return self.send_json({"error":"Driver ID or password did not match."},401)
            return self.send_json({"driver":public_driver(row)})
        if path == "/api/login/admin":
            email=str(data.get("email","")).strip(); password=str(data.get("password",""))
            with database() as db:
                admin_row=db.execute("SELECT * FROM admins WHERE email=? COLLATE NOCASE",(email,)).fetchone() if email else None
                if not admin_row or not password_matches(password,admin_row["password_hash"]):
                    return self.send_json({"error":"Admin email or password did not match."},401)
                token=secrets.token_hex(24)
                db.execute("UPDATE admins SET session_token=? WHERE id=?",(token,admin_row["id"]))
            return self.send_json({"ok":True,"admin":public_admin(admin_row),"adminToken":token})
        if path == "/api/report/driver":
            try: uid=int(data.get("userId",0)); did=int(data.get("driverId",0))
            except (ValueError,TypeError): return self.send_json({"error":"Invalid report details."},400)
            category=str(data.get("category","")).strip(); details=str(data.get("details","")).strip()
            allowed=("Overcharging","Late arrival","Reckless driving","Rude behavior","Vehicle condition","Other")
            if category not in allowed or len(details)<5:
                return self.send_json({"error":"Choose a valid category and describe the issue (at least 5 characters)."},400)
            with database() as db:
                u=db.execute("SELECT * FROM users WHERE id=?",(uid,)).fetchone()
                d=db.execute("SELECT id FROM drivers WHERE id=?",(did,)).fetchone()
                if not u or not d: return self.send_json({"error":"Passenger or driver was not found."},404)
                cur=db.execute("INSERT INTO driver_reports(driver_id,user_id,reporter_name,category,details) VALUES(?,?,?,?,?)",(did,uid,u["name"],category,details))
                row=db.execute("SELECT * FROM driver_reports WHERE id=?",(cur.lastrowid,)).fetchone()
            return self.send_json({"report":public_report(row)},201)
        if path == "/api/admin/user/delete":
            try: uid=int(data.get("userId",0))
            except (ValueError,TypeError): return self.send_json({"error":"Invalid user ID."},400)
            with database() as db:
                if not require_admin(db,data): return self.send_json({"error":"Admin authentication required."},401)
                if not db.execute("SELECT 1 FROM users WHERE id=?",(uid,)).fetchone(): return self.send_json({"error":"User not found."},404)
                db.execute("UPDATE driver_reports SET user_id=NULL WHERE user_id=?",(uid,))
                db.execute("DELETE FROM rides WHERE user_id=?",(uid,))
                db.execute("DELETE FROM users WHERE id=?",(uid,))
            return self.send_json({"ok":True})
        if path == "/api/admin/report/action":
            try: report_id=int(data.get("reportId",0))
            except (ValueError,TypeError): return self.send_json({"error":"Invalid report ID."},400)
            status=str(data.get("status","")).strip(); note=str(data.get("adminNote","")).strip()
            if status not in ("Open","Reviewed","Resolved"): return self.send_json({"error":"Invalid report status."},400)
            with database() as db:
                if not require_admin(db,data): return self.send_json({"error":"Admin authentication required."},401)
                cur=db.execute("UPDATE driver_reports SET status=?, admin_note=? WHERE id=?",(status,note,report_id))
                if cur.rowcount==0: return self.send_json({"error":"Report not found."},404)
                row=db.execute("SELECT * FROM driver_reports WHERE id=?",(report_id,)).fetchone()
            return self.send_json({"ok":True,"report":public_report(row)})
        if path == "/api/admin/driver/toggle":
            try: did=int(data.get("driverId",0))
            except (ValueError,TypeError): return self.send_json({"error":"Invalid driver ID."},400)
            with database() as db:
                if not require_admin(db,data): return self.send_json({"error":"Admin authentication required."},401)
                cur=db.execute("UPDATE drivers SET available=? WHERE id=?",(1 if data.get("available") else 0,did))
                row=db.execute("SELECT * FROM drivers WHERE id=?",(did,)).fetchone()
            if not cur.rowcount or not row: return self.send_json({"error":"Driver not found."},404)
            return self.send_json({"ok":True,"driver":public_driver(row)})
        if path == "/api/driver/availability":
            try: did=int(data.get("driverId",0))
            except (ValueError,TypeError): did=0
            with database() as db:
                cur=db.execute("UPDATE drivers SET available=? WHERE id=?",(1 if data.get("available") else 0,did))
                row=db.execute("SELECT * FROM drivers WHERE id=?",(did,)).fetchone()
            if not cur.rowcount or not row: return self.send_json({"error":"Driver not found."},404)
            return self.send_json({"driver":public_driver(row)})
        if path == "/api/driver/request/action":
            try: request_id=int(data.get("requestId",0)); driver_id=int(data.get("driverId",0))
            except (ValueError,TypeError): return self.send_json({"error":"Invalid request."},400)
            action=data.get("action")
            if action not in ("Accept","Decline"): return self.send_json({"error":"Choose accept or decline."},400)
            with database() as db:
                status={"Accept":"Accepted","Decline":"Declined"}[action]
                cur=db.execute("UPDATE ride_requests SET status=? WHERE id=? AND driver_id=? AND status='Pending'",(status,request_id,driver_id))
            if cur.rowcount==0: return self.send_json({"error":"This request is no longer pending."},409)
            return self.send_json({"ok":True})
        if path == "/api/book":
            pickup=str(data.get("pickup","")).strip(); dropoff=str(data.get("dropoff","")).strip()
            try:
                km=float(data.get("distance",0)); uid=int(data.get("userId",0)); did=int(data.get("driverId",0))
                eta_minutes=max(2,min(40,int(float(data.get("etaMinutes",8)))))
                trip_minutes=max(2,min(40,int(float(data.get("tripMinutes",math.ceil(km*1.5+1))))))
                pickup_lat=float(data.get("pickupLat")); pickup_lng=float(data.get("pickupLng"))
                dropoff_lat=float(data.get("dropoffLat")); dropoff_lng=float(data.get("dropoffLng"))
            except (TypeError,ValueError): return self.send_json({"error":"Invalid ride details."},400)
            in_peshawar=lambda lat,lng: 33.85 <= lat <= 34.15 and 71.35 <= lng <= 71.70
            if not in_peshawar(pickup_lat,pickup_lng) or not in_peshawar(dropoff_lat,dropoff_lng): return self.send_json({"error":"Pickup and drop-off must be inside the Peshawar service area."},400)
            if pickup==dropoff and abs(pickup_lat-dropoff_lat)<0.0005 and abs(pickup_lng-dropoff_lng)<0.0005: return self.send_json({"error":"Pickup and drop-off must be different places."},400)
            if not 0 < km <= 200: return self.send_json({"error":"Distance must be between 1 and 200 km."},400)
            with database() as db:
                d=db.execute("SELECT * FROM drivers WHERE id=?",(did,)).fetchone()
                u=db.execute("SELECT id FROM users WHERE id=?",(uid,)).fetchone()
                if not d or not u: return self.send_json({"error":"Passenger or driver account was not found."},404)
                if db.execute("SELECT 1 FROM rides WHERE user_id=? AND status IN ('Active','Arrived','In Progress')",(uid,)).fetchone():
                    return self.send_json({"error":"You already have an active ride. Cancel or complete it before booking another."},409)
                if not d["available"] or km>d["max_distance"] or d["vehicle"]!=data.get("vehicle"):
                    return self.send_json({"error":"This driver is no longer available for this trip."},409)
                rate={"Bike":34,"Car":58,"Rickshaw":42}.get(d["vehicle"])
                if rate is None: return self.send_json({"error":"Invalid vehicle type."},400)
                fare=max(100,round(km*rate+({"Bike":20,"Car":35,"Rickshaw":25}[d["vehicle"]])+d["offer_adjustment"]))
                arrival_at=(datetime.now(timezone.utc)+timedelta(minutes=eta_minutes)).isoformat(timespec="seconds")
                cur=db.execute("INSERT INTO rides(user_id,driver_id,pickup,dropoff,distance,vehicle,fare,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,status,arrival_at,arrival_minutes,trip_minutes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",(uid,did,pickup,dropoff,km,d["vehicle"],fare,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,"Active",arrival_at,eta_minutes,trip_minutes))
                db.execute("UPDATE drivers SET rides=rides+1, earned=earned+?, rating=MIN(5,rating+0.01) WHERE id=?",(fare,did))
                ride=db.execute("SELECT * FROM rides WHERE id=?",(cur.lastrowid,)).fetchone()
                driver_row=db.execute("SELECT * FROM drivers WHERE id=?",(did,)).fetchone()
            return self.send_json({"ride":public_ride(ride),"driver":public_driver(driver_row)},201)
        if path == "/api/ride/cancel":
            try: ride_id=int(data.get("rideId",0)); user_id=int(data.get("userId",0))
            except (ValueError,TypeError): return self.send_json({"error":"Invalid ride."},400)
            with database() as db:
                cur=db.execute("UPDATE rides SET status='Cancelled' WHERE id=? AND user_id=? AND status IN ('Active','Arrived','In Progress')",(ride_id,user_id))
            if cur.rowcount==0: return self.send_json({"error":"No active ride was found to cancel."},409)
            return self.send_json({"ok":True})
        if path == "/api/ride/fast-forward":
            try: ride_id=int(data.get("rideId",0)); user_id=int(data.get("userId",0))
            except (ValueError,TypeError): return self.send_json({"error":"Invalid ride."},400)
            now=datetime.now(timezone.utc).isoformat(timespec="seconds")
            with database() as db:
                row=db.execute("SELECT * FROM rides WHERE id=? AND user_id=? AND status IN ('Active','In Progress')",(ride_id,user_id)).fetchone()
                if not row: return self.send_json({"error":"No active ride was found to fast-forward."},409)
                if row["status"]=="Active":
                    db.execute("UPDATE rides SET status='Arrived', arrival_at=? WHERE id=?",(now,ride_id))
                else:
                    db.execute("UPDATE rides SET trip_ends_at=? WHERE id=?",(now,ride_id))
                updated=db.execute("SELECT * FROM rides WHERE id=?",(ride_id,)).fetchone()
            return self.send_json({"ok":True,"arrivalAt":updated["arrival_at"],"ride":public_ride(updated)})
        if path == "/api/ride/arrived":
            try: ride_id=int(data.get("rideId",0)); user_id=int(data.get("userId",0))
            except (ValueError,TypeError): return self.send_json({"error":"Invalid ride."},400)
            now=datetime.now(timezone.utc).isoformat(timespec="seconds")
            with database() as db:
                row=db.execute("SELECT * FROM rides WHERE id=? AND user_id=? AND status IN ('Active','Arrived')",(ride_id,user_id)).fetchone()
                if not row: return self.send_json({"error":"No approaching ride was found."},409)
                if row["status"]=="Active":
                    db.execute("UPDATE rides SET status='Arrived', arrival_at=? WHERE id=?",(now,ride_id))
                    row=db.execute("SELECT * FROM rides WHERE id=?",(ride_id,)).fetchone()
            return self.send_json({"ok":True,"ride":public_ride(row)})
        if path == "/api/ride/start":
            try: ride_id=int(data.get("rideId",0)); user_id=int(data.get("userId",0))
            except (ValueError,TypeError): return self.send_json({"error":"Invalid ride."},400)
            now=datetime.now(timezone.utc)
            with database() as db:
                row=db.execute("SELECT * FROM rides WHERE id=? AND user_id=? AND status IN ('Active','Arrived')",(ride_id,user_id)).fetchone()
                if not row: return self.send_json({"error":"Ride is not ready to start."},409)
                trip_minutes=row["trip_minutes"] or max(2,min(40,math.ceil(row["distance"]*1.5+1)))
                started_at=now.isoformat(timespec="seconds")
                ends_at=(now+timedelta(minutes=trip_minutes)).isoformat(timespec="seconds")
                db.execute("UPDATE rides SET status='In Progress', trip_minutes=?, trip_started_at=?, trip_ends_at=? WHERE id=?",(trip_minutes,started_at,ends_at,ride_id))
                updated=db.execute("SELECT * FROM rides WHERE id=?",(ride_id,)).fetchone()
            return self.send_json({"ok":True,"ride":public_ride(updated)})
        if path == "/api/ride/complete":
            try: ride_id=int(data.get("rideId",0)); user_id=int(data.get("userId",0))
            except (ValueError,TypeError): return self.send_json({"error":"Invalid ride."},400)
            with database() as db:
                cur=db.execute("UPDATE rides SET status='Completed' WHERE id=? AND user_id=? AND status='In Progress'",(ride_id,user_id))
                if cur.rowcount==0: return self.send_json({"error":"No in-progress ride was found to complete."},409)
                updated=db.execute("SELECT * FROM rides WHERE id=?",(ride_id,)).fetchone()
            return self.send_json({"ok":True,"ride":public_ride(updated)})
        return self.send_json({"error":"Endpoint not found."},404)
    def do_GET(self):
        if self.path.startswith("/api/"):
            try: self.api()
            except Exception as e: self.send_json({"error":str(e)},500)
        else:
            if self.path == "/": self.path="/index.html"
            super().do_GET()
    def do_POST(self):
        try: self.api()
        except ValueError as e: self.send_json({"error":str(e)},400)
        except Exception as e: self.send_json({"error":str(e)},500)

if __name__ == "__main__":
    init_db()
    print(f"SmartRide running at http://127.0.0.1:{PORT}")
    print(f"SQLite database: {DB}")
    ThreadingHTTPServer(("0.0.0.0",PORT),Handler).serve_forever()
