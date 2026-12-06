# SmartRide Booking & Management System

SmartRide is an OOP semester project with a browser GUI (`web/`), a Python standard-library web/API server, and a SQLite database. The passenger, driver, and admin views share persistent account, fleet, and ride data through the API.

## Run the web app

From the project directory:

```sh
python3 server.py
```

Open [http://localhost:8000](http://localhost:8000). Python 3 is the only server dependency. SQLite creates `smartride.sqlite3` automatically in this directory.

The first run seeds a 50-driver demo fleet with sample Peshawar map locations and fare offers (IDs 101–150):

| Driver ID | Password |
| --- | --- |
| 101 | `driver@101` |
| 102 | `driver@102` |
| 103 | `driver@103` |
| 104 | `driver@104` |
| 105–150 | `driver@<ID>` |

Admin account (stored in SQLite `admins` table): email `p250714@pwr.nu.edu.pk`, password `Salman123` (set `SMARTRIDE_ADMIN_PASSWORD` before first initialization to override). The admin control center allows deleting registered passengers, reviewing and resolving driver reports, and suspending or activating fleet drivers. Passengers can also submit driver reports from their ride list.

Passenger registrations are stored in SQLite with unique case-insensitive email addresses and salted PBKDF2 password hashes. Ride bookings store passenger/driver IDs, Peshawar pickup/drop-off locations, distance, vehicle, fare, and status. The UI suggests 10 local locations including University of Peshawar, University Town, Hayatabad Phase 3, Saddar Bazaar, Qissa Khwani Bazaar, Karkhano Market, and Bacha Khan International Airport; pickup can also use your live GPS pin.

The booking map uses Leaflet and OpenStreetMap tiles, so the browser needs an internet connection for map display. Use **◎ Use my live location** to request browser geolocation (works on `localhost` or HTTPS), or click/drag the map to set a pickup pin. Select a Peshawar drop-off from the suggestions. Choosing **Find available drivers** shows animated 1, 3, 5, 7, and 10 km search circles for 4.5 seconds, then presents offers one at a time with next, confirm, and decline actions. Driver offers are sorted by distance and stay near the estimated fare. The read-only trip distance and route geometry use the OSRM road-routing service when reachable, then fall back to an estimate. Driver portal accounts include three sample ride requests each with working accept/decline actions. After a passenger confirms, an ETA countdown and approaching-driver animation appear on the active ride map. Once the driver reaches pickup, the ride enters a waiting state with an **I'm in the car — Start ride** button that animates the trip toward the destination until completed. A passenger must complete or cancel the active ride before booking another. Use **Fast-forward demo** / **Fast-forward trip** to skip waiting during a presentation. Driver pins and requests are demo data, not a live dispatch service.

The web version uses the SQLite backend and does not read or write the C++ program's `.dat` files. The C++ OOP implementation remains in `Smart_Ride_Booking-_-_Management-System_Project.cpp`.
