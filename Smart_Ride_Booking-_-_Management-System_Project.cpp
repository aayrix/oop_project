#include <gtk/gtk.h>
#include <algorithm>
#include <ctime>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

// SmartRide desktop application. Domain objects are kept separate from GTK callbacks.
enum class RideStatus { Pending, Accepted, Completed, Cancelled };
enum class VehicleType { Bike, Car, Rickshaw };

static std::string vehicleName(VehicleType v) {
    switch (v) { case VehicleType::Bike: return "Bike"; case VehicleType::Car: return "Car"; default: return "Rickshaw"; }
}
static long long hashPassword(const std::string& p) { unsigned long long h=146'959'810'393'466'560'3ULL; for(unsigned char c:p){ h^=c; h*=1'099'511'628'211ULL; } return static_cast<long long>(h); }
class Security {
public:
    static long long hash(const std::string& password) { return hashPassword(password); }
    static bool validEmail(const std::string& email) { return email.find('@')!=std::string::npos && email.find('.')!=std::string::npos; }
    static bool validName(const std::string& name) { return name.size()>=2 && name.find_first_of("0123456789") == std::string::npos; }
    static bool validPhone(const std::string& phone) { return phone.size()>=8 && phone.find_first_not_of("+0123456789 -") == std::string::npos; }
    static bool validCity(const std::string& city) { return !city.empty(); }
};

class Person {
protected:
    int id=0; std::string name, phone, city;
public:
    Person()=default;
    Person(int i,std::string n,std::string p,std::string c):id(i),name(std::move(n)),phone(std::move(p)),city(std::move(c)){}
    virtual ~Person()=default;
    virtual std::string showProfile() const=0;
    int getId() const{return id;} const std::string& getName()const{return name;}
    const std::string& getPhone()const{return phone;} const std::string& getCity()const{return city;}
};
class User:public Person {
    std::string email; long long password=0; double totalSpent=0; std::vector<int> history;
public:
    User()=default;
    User(int i,std::string n,std::string e,std::string p,std::string c,long long h):Person(i,std::move(n),std::move(p),std::move(c)),email(std::move(e)),password(h){}
    const std::string& getEmail()const{return email;} bool authenticate(const std::string& p)const{return password==Security::hash(p);}
    void addRide(int r,double fare){history.push_back(r);totalSpent+=fare;}
    const std::vector<int>& getHistory()const{return history;} double spent()const{return totalSpent;}
    std::string showProfile()const override{return name+"\n"+email+"\n"+phone+"\n"+city;}
    friend class SmartRideSystem;
};
class Driver:public Person {
    static int completedRideCount;
    VehicleType vehicle=VehicleType::Car; std::string plate; long long password=0; double rating=5, earned=0, maxDistance=30; int trips=0; bool available=true;
public:
    Driver()=default;
    Driver(int i,std::string n,std::string p,std::string c,VehicleType v,std::string pl,double maxd,long long h):Person(i,std::move(n),std::move(p),std::move(c)),vehicle(v),plate(std::move(pl)),password(h),maxDistance(maxd){}
    bool authenticate(const std::string& p)const{return password==Security::hash(p);} VehicleType getVehicle()const{return vehicle;}
    bool isAvailable()const{return available;} void setAvailable(bool b){available=b;} double getRating()const{return rating;}
    double getEarned()const{return earned;} int getTrips()const{return trips;} double getMaxDistance()const{return maxDistance;}
    double fare(double km)const{double rate=vehicle==VehicleType::Bike?34:vehicle==VehicleType::Car?58:42;return rate*km+(vehicle==VehicleType::Bike?20:35);}
    void complete(double amount,double score){++trips;++completedRideCount;earned+=amount;rating=(rating*(trips-1)+score)/trips;}
    static int completedRides(){return completedRideCount;}
    bool operator>(const Driver& d)const{return rating>d.rating;} bool operator==(const Driver& d)const{return id==d.id;}
    std::string showProfile()const override{return name+"\n"+vehicleName(vehicle)+" - "+plate+"\nRating "+std::to_string(rating)+" / 5";}
    friend std::ostream& operator<<(std::ostream& o,const Driver& d){return o<<"D-"<<d.id<<"  "<<d.name<<"  |  "<<vehicleName(d.vehicle)<<"  |  "<<std::fixed<<std::setprecision(1)<<d.rating<<" / 5"<<(d.available?"  |  Online":"  |  Offline");}
    friend class SmartRideSystem;
};
class Admin {
    std::string username="Owner"; long long password=Security::hash("Owner110"); int level=3;
public:
    bool authenticate(const std::string& p)const{return hashPassword(p)==password;}
    bool operator>(const Admin& a)const{return level>a.level;} bool operator==(const Admin& a)const{return level==a.level;}
    friend std::ostream& operator<<(std::ostream& o,const Admin& a){return o<<a.username<<"  |  Access level "<<a.level;}
};
class Ride {
public:
    int id=0,userId=0,driverId=0; std::string pickup,dropoff,date; double distance=0,fare=0; VehicleType vehicle=VehicleType::Car; RideStatus status=RideStatus::Completed;
};

class SmartRideSystem {
    static int launchCount;
    std::vector<User> users; std::vector<Driver> drivers; std::vector<Ride> rides;
    User* currentUser=nullptr; Driver* currentDriver=nullptr; int nextRide=5001;
    static constexpr const char* USERS="users.dat"; static constexpr const char* DRIVERS="drivers.dat"; static constexpr const char* RIDES="rides.dat";
    static std::string today(){std::time_t t=std::time(nullptr);std::tm* tm=std::localtime(&t);char b[16];std::strftime(b,sizeof b,"%d-%m-%Y",tm);return b;}
    void load(){
        {std::ifstream f(USERS);int id;std::string n,e,p,c;long long h;while(f>>id>>std::quoted(n)>>std::quoted(e)>>std::quoted(p)>>std::quoted(c)>>h)users.emplace_back(id,n,e,p,c,h);}
        {std::ifstream f(DRIVERS);int id,v,trips;std::string n,p,c,plate;double md,r,earned;long long h;bool online;while(f>>id>>std::quoted(n)>>std::quoted(p)>>std::quoted(c)>>v>>std::quoted(plate)>>md>>r>>trips>>earned>>online>>h){drivers.emplace_back(id,n,p,c,static_cast<VehicleType>(v),plate,md,h);auto& d=drivers.back();d.rating=r;d.trips=trips;d.earned=earned;d.available=online;}}
        {std::ifstream f(RIDES);int v,s;Ride r;while(f>>r.id>>r.userId>>r.driverId>>std::quoted(r.pickup)>>std::quoted(r.dropoff)>>r.distance>>r.fare>>v>>s>>std::quoted(r.date)){r.vehicle=static_cast<VehicleType>(v);r.status=static_cast<RideStatus>(s);rides.push_back(r);nextRide=std::max(nextRide,r.id+1);}}
        // Rebuild passenger history from the ride ledger so restart does not erase it.
        for(const Ride& r:rides) for(User& u:users) if(u.id==r.userId){u.addRide(r.id,r.fare);break;}
        if(drivers.empty()){
            drivers.emplace_back(101,"Zubair Khan","+923001234567","Peshawar",VehicleType::Car,"LEA-789",60,Security::hash("driver@101"));
            drivers.emplace_back(102,"Saad Ali","+923011112233","Peshawar",VehicleType::Bike,"LHR-456",25,Security::hash("driver@102"));
            drivers.emplace_back(103,"Ahmed Raza","+923321234567","Peshawar",VehicleType::Car,"KHI-321",80,Security::hash("driver@103"));
            drivers.emplace_back(104,"Bilal Mehmood","+923451234567","Peshawar",VehicleType::Rickshaw,"ISB-654",20,Security::hash("driver@104"));saveDrivers();
        }
    }
    void saveUsers()const{std::ofstream f(USERS);for(auto&u:users)f<<u.id<<' '<<std::quoted(u.name)<<' '<<std::quoted(u.email)<<' '<<std::quoted(u.phone)<<' '<<std::quoted(u.city)<<' '<<u.password<<'\n';}
    void saveDrivers()const{std::ofstream f(DRIVERS);for(auto&d:drivers)f<<d.id<<' '<<std::quoted(d.name)<<' '<<std::quoted(d.phone)<<' '<<std::quoted(d.city)<<' '<<(int)d.vehicle<<' '<<std::quoted(d.plate)<<' '<<d.maxDistance<<' '<<d.rating<<' '<<d.trips<<' '<<d.earned<<' '<<d.available<<' '<<d.password<<'\n';}
    void saveRides()const{std::ofstream f(RIDES);for(auto&r:rides)f<<r.id<<' '<<r.userId<<' '<<r.driverId<<' '<<std::quoted(r.pickup)<<' '<<std::quoted(r.dropoff)<<' '<<r.distance<<' '<<r.fare<<' '<<(int)r.vehicle<<' '<<(int)r.status<<' '<<std::quoted(r.date)<<'\n';}
public:
    SmartRideSystem(){++launchCount;load();} static int launches(){return launchCount;} const std::vector<User>& getUsers()const{return users;} const std::vector<Driver>& getDrivers()const{return drivers;} const std::vector<Ride>& getRides()const{return rides;}
    User* findUser(const std::string&e,const std::string&p){for(auto&u:users)if(u.email==e&&u.authenticate(p))return &u;return nullptr;}
    Driver* findDriver(int id,const std::string&p){for(auto&d:drivers)if(d.id==id&&d.authenticate(p))return &d;return nullptr;}
    User* registerUser(std::string n,std::string e,std::string p,std::string phone,std::string city,std::string&error){
        if(!Security::validName(n)||!Security::validEmail(e)||p.size()<8||!Security::validPhone(phone)||!Security::validCity(city)){error="Please complete every field. Use a valid name, email, phone, city, and password of at least 8 characters.";return nullptr;}
        for(auto&u:users)if(u.email==e){error="An account already exists for this email.";return nullptr;}
        int id=1001;for(auto&u:users)id=std::max(id,u.id+1);users.emplace_back(id,n,e,phone,city,Security::hash(p));saveUsers();return &users.back();
    }
    void logout(){currentUser=nullptr;currentDriver=nullptr;} void setUser(User*u){currentUser=u;currentDriver=nullptr;}void setDriver(Driver*d){currentDriver=d;currentUser=nullptr;}
    User* user()const{return currentUser;}Driver* driver()const{return currentDriver;}
    bool book(User&u,Driver&d,std::string from,std::string to,double km,double fare,double score){Ride r;r.id=nextRide++;r.userId=u.id;r.driverId=d.id;r.pickup=from;r.dropoff=to;r.distance=km;r.fare=fare;r.vehicle=d.vehicle;r.date=today();rides.push_back(r);u.addRide(r.id,fare);d.complete(fare,score);saveRides();saveUsers();saveDrivers();return true;}
    void persistDrivers(){saveDrivers();}
};
int Driver::completedRideCount=0;
int SmartRideSystem::launchCount=0;

// ---------------- GTK presentation ----------------
static SmartRideSystem app; static GtkWidget *window,*content,*statusLabel;
static GtkWidget* label(const std::string&s,const char*size="14",const char*color="#dce6f5"){GtkWidget*w=gtk_label_new(s.c_str());gtk_widget_set_halign(w,GTK_ALIGN_START);std::string m="<span size='"+std::string(size)+"' foreground='"+color+"'>"+g_markup_escape_text(s.c_str(),-1)+"</span>";gtk_label_set_markup(GTK_LABEL(w),m.c_str());return w;}
static GtkWidget* button(const char*s){GtkWidget*w=gtk_button_new_with_label(s);gtk_widget_set_size_request(w,-1,42);return w;}
static GtkWidget* entry(const char*hint,bool secret=false){GtkWidget*w=gtk_entry_new();gtk_entry_set_placeholder_text(GTK_ENTRY(w),hint);gtk_entry_set_visibility(GTK_ENTRY(w),!secret);gtk_entry_set_input_purpose(GTK_ENTRY(w),secret?GTK_INPUT_PURPOSE_PASSWORD:GTK_INPUT_PURPOSE_FREE_FORM);return w;}
static void clearContent(){GList*children=gtk_container_get_children(GTK_CONTAINER(content));for(GList*i=children;i;i=i->next)gtk_widget_destroy(GTK_WIDGET(i->data));g_list_free(children);}
static GtkWidget* card(const char*title,const char*subtitle){GtkWidget*b=gtk_box_new(GTK_ORIENTATION_VERTICAL,9);gtk_widget_set_name(b,"card");gtk_container_set_border_width(GTK_CONTAINER(b),22);gtk_box_pack_start(GTK_BOX(b),label(title,"18000","#f4f7ff"),FALSE,FALSE,0);gtk_box_pack_start(GTK_BOX(b),label(subtitle,"11000","#91a3bd"),FALSE,FALSE,0);return b;}
static void toast(const std::string&s){gtk_label_set_text(GTK_LABEL(statusLabel),s.c_str());}
static void route(const char*name);
static void setView(GtkWidget*w){clearContent();gtk_box_pack_start(GTK_BOX(content),w,FALSE,FALSE,0);gtk_widget_show_all(content);}
static void addRow(GtkWidget*box,GtkWidget*w){gtk_box_pack_start(GTK_BOX(box),w,FALSE,FALSE,0);}
static GtkWidget* formField(GtkWidget*box,const char*caption,GtkWidget*e){addRow(box,label(caption,"10000","#a8b7cc"));addRow(box,e);return e;}
static void dialogMessage(const char*title,const std::string&message){GtkWidget*d=gtk_message_dialog_new(GTK_WINDOW(window),GTK_DIALOG_MODAL,GTK_MESSAGE_INFO,GTK_BUTTONS_OK,"%s",title);gtk_message_dialog_format_secondary_text(GTK_MESSAGE_DIALOG(d),"%s",message.c_str());gtk_dialog_run(GTK_DIALOG(d));gtk_widget_destroy(d);}
static void loginPassenger(GtkWidget*,gpointer data){GtkWidget**f=(GtkWidget**)data;User*u=app.findUser(gtk_entry_get_text(GTK_ENTRY(f[0])),gtk_entry_get_text(GTK_ENTRY(f[1])));if(!u){toast("Email or password did not match.");return;}app.setUser(u);route("Passenger dashboard");}
static void loginDriver(GtkWidget*,gpointer data){GtkWidget**f=(GtkWidget**)data;char*end=nullptr;int id=(int)strtol(gtk_entry_get_text(GTK_ENTRY(f[0])),&end,10);Driver*d=app.findDriver(id,gtk_entry_get_text(GTK_ENTRY(f[1])));if(!d){toast("Driver ID or password did not match.");return;}app.setDriver(d);route("Driver dashboard");}
static void registerPassenger(GtkWidget*,gpointer data){GtkWidget**f=(GtkWidget**)data;std::string error;User*u=app.registerUser(gtk_entry_get_text(GTK_ENTRY(f[0])),gtk_entry_get_text(GTK_ENTRY(f[1])),gtk_entry_get_text(GTK_ENTRY(f[2])),gtk_entry_get_text(GTK_ENTRY(f[3])),gtk_entry_get_text(GTK_ENTRY(f[4])),error);if(!u){toast(error);return;}app.setUser(u);route("Passenger dashboard");toast("Your account is ready.");}
static void rideDialog(GtkWidget*,gpointer){User*u=app.user();if(!u)return;GtkWidget*d=gtk_dialog_new_with_buttons("Book a ride",GTK_WINDOW(window),GTK_DIALOG_MODAL,"Cancel",GTK_RESPONSE_CANCEL,"Find drivers",GTK_RESPONSE_ACCEPT,NULL);GtkWidget*box=gtk_dialog_get_content_area(GTK_DIALOG(d));gtk_container_set_border_width(GTK_CONTAINER(box),18);GtkWidget*from=entry("Pickup location"),*to=entry("Drop-off location"),*km=entry("Distance in km"),*offer=entry("Your fare offer (Rs.)");GtkWidget*combo=gtk_combo_box_text_new();gtk_combo_box_text_append_text(GTK_COMBO_BOX_TEXT(combo),"Bike");gtk_combo_box_text_append_text(GTK_COMBO_BOX_TEXT(combo),"Car");gtk_combo_box_text_append_text(GTK_COMBO_BOX_TEXT(combo),"Rickshaw");gtk_combo_box_set_active(GTK_COMBO_BOX(combo),1);formField(box,"PICKUP",from);formField(box,"DROP-OFF",to);formField(box,"DISTANCE",km);formField(box,"VEHICLE",combo);formField(box,"YOUR OFFER",offer);gtk_widget_show_all(d);if(gtk_dialog_run(GTK_DIALOG(d))!=GTK_RESPONSE_ACCEPT){gtk_widget_destroy(d);return;}double dist=atof(gtk_entry_get_text(GTK_ENTRY(km))),budget=atof(gtk_entry_get_text(GTK_ENTRY(offer)));int vi=gtk_combo_box_get_active(GTK_COMBO_BOX(combo));VehicleType v=(VehicleType)std::max(0,vi);std::string a=gtk_entry_get_text(GTK_ENTRY(from)),b=gtk_entry_get_text(GTK_ENTRY(to));gtk_widget_destroy(d);if(a.empty()||b.empty()||dist<=0||dist>200||budget<=0){dialogMessage("Check ride details","Enter pickup, drop-off, a distance from 0 to 200 km, and a positive offer.");return;}std::vector<Driver*>matches;for(const Driver&cd:app.getDrivers()){Driver*dr=const_cast<Driver*>(&cd);if(dr->isAvailable()&&dr->getVehicle()==v&&dist<=dr->getMaxDistance())matches.push_back(dr);}if(matches.empty()){dialogMessage("No drivers found","There are no online drivers for this vehicle and distance.");return;}GtkWidget*pick=gtk_dialog_new_with_buttons("Choose your driver",GTK_WINDOW(window),GTK_DIALOG_MODAL,"Cancel",GTK_RESPONSE_CANCEL,"Continue",GTK_RESPONSE_ACCEPT,NULL);GtkWidget*area=gtk_dialog_get_content_area(GTK_DIALOG(pick));GtkWidget*list=gtk_list_box_new();gtk_list_box_set_selection_mode(GTK_LIST_BOX(list),GTK_SELECTION_SINGLE);for(Driver*dr:matches){std::ostringstream ss;ss<<*dr<<"  |  Rs. "<<std::fixed<<std::setprecision(0)<<dr->fare(dist);GtkWidget*row=gtk_label_new(ss.str().c_str());gtk_widget_set_halign(row,GTK_ALIGN_START);gtk_container_set_border_width(GTK_CONTAINER(row),12);gtk_list_box_insert(GTK_LIST_BOX(list),row,-1);}gtk_container_add(GTK_CONTAINER(area),list);gtk_widget_show_all(pick);int response=gtk_dialog_run(GTK_DIALOG(pick));GtkListBoxRow*row=gtk_list_box_get_selected_row(GTK_LIST_BOX(list));int selected=row?gtk_list_box_row_get_index(row):-1;gtk_widget_destroy(pick);if(response!=GTK_RESPONSE_ACCEPT||selected<0)return;Driver*dr=matches[selected];double fare=dr->fare(dist);if(budget<fare*.75){dialogMessage("Offer is too low","Try an offer closer to the driver's fare estimate.");return;}GtkWidget*confirm=gtk_message_dialog_new(GTK_WINDOW(window),GTK_DIALOG_MODAL,GTK_MESSAGE_QUESTION,GTK_BUTTONS_YES_NO,"Confirm your ride?");std::ostringstream details;details<<a<<" to "<<b<<"\n"<<dr->getName()<<" · "<<vehicleName(v)<<"\nFare: Rs. "<<std::fixed<<std::setprecision(0)<<fare;gtk_message_dialog_format_secondary_text(GTK_MESSAGE_DIALOG(confirm),"%s",details.str().c_str());int answer=gtk_dialog_run(GTK_DIALOG(confirm));gtk_widget_destroy(confirm);if(answer!=GTK_RESPONSE_YES)return;app.book(*u,*dr,a,b,dist,fare,5.0);route("Passenger dashboard");toast("Ride confirmed. Have a safe trip!");}
static void toggleDriver(GtkWidget*,gpointer){Driver*d=app.driver();if(!d)return;d->setAvailable(!d->isAvailable());app.persistDrivers();route("Driver dashboard");}
static void logout(GtkWidget*,gpointer){app.logout();route("Welcome");}
static void viewRides(){GtkWidget*v=gtk_box_new(GTK_ORIENTATION_VERTICAL,14);addRow(v,label("Your ride history","22000","#f4f7ff"));User*u=app.user();int n=0;for(const Ride&r:app.getRides())if(r.userId==u->getId()){std::ostringstream s;s<<"#"<<r.id<<"   "<<r.pickup<<"  →  "<<r.dropoff<<"     Rs. "<<std::fixed<<std::setprecision(0)<<r.fare<<"   ·   "<<r.date;GtkWidget*c=card("COMPLETED",s.str().c_str());addRow(v,c);++n;}if(!n)addRow(v,label("No rides yet. Your completed rides will appear here."));setView(v);}
static void viewProfile(){User*u=app.user();GtkWidget*v=gtk_box_new(GTK_ORIENTATION_VERTICAL,16);addRow(v,label("Your profile","22000","#f4f7ff"));addRow(v,card(u->getName().c_str(),u->showProfile().c_str()));std::ostringstream x;x<<u->getHistory().size()<<" completed rides   ·   Rs. "<<std::fixed<<std::setprecision(0)<<u->spent()<<" total spend";addRow(v,label(x.str().c_str(),"12000","#5fe0c0"));setView(v);}
static void adminLogin(GtkWidget*,gpointer data){GtkWidget*e=(GtkWidget*)data;Admin a;if(!a.authenticate(gtk_entry_get_text(GTK_ENTRY(e)))){toast("Admin password incorrect. Default: Owner110");return;}route("Admin dashboard");}
static void route(const char*name){clearContent();std::string page=name;GtkWidget*root=gtk_box_new(GTK_ORIENTATION_VERTICAL,18);gtk_container_set_border_width(GTK_CONTAINER(root),28);
 if(page=="Welcome"){GtkWidget*hero=card("Your city. Your ride. Your choice.","Book a trusted ride across Peshawar with SmartRide.");addRow(hero,label("Fair fares · Verified drivers · Simple booking","11000","#5fe0c0"));addRow(root,hero);GtkWidget*grid=gtk_grid_new();gtk_grid_set_row_spacing(GTK_GRID(grid),12);gtk_grid_set_column_spacing(GTK_GRID(grid),12);const char*names[]={"Passenger login","Create account","Driver login","Admin access"};const char*pages[]={"Passenger login","Create account","Driver login","Admin login"};for(int i=0;i<4;i++){GtkWidget*b=button(names[i]);g_signal_connect_swapped(b,"clicked",G_CALLBACK(route),(gpointer)pages[i]);gtk_grid_attach(GTK_GRID(grid),b,i%2,i/2,1,1);}addRow(root,grid);}
 else if(page=="Passenger login"||page=="Driver login"||page=="Admin login"||page=="Create account"){addRow(root,label(page.c_str(),"22000","#f4f7ff"));addRow(root,label("Sign in to continue to your SmartRide account."));GtkWidget*form=gtk_box_new(GTK_ORIENTATION_VERTICAL,10);GtkWidget**fields=nullptr;int count=page=="Create account"?5:page=="Passenger login"||page=="Driver login"?2:1;fields=new GtkWidget*[count];if(page=="Create account"){const char*ph[]={"Full name","Email address","Password (8+ characters)","Phone number","City"};for(int i=0;i<count;i++)fields[i]=formField(form,ph[i],entry(ph[i],i==2));}else if(page=="Passenger login"){fields[0]=formField(form,"EMAIL",entry("you@example.com"));fields[1]=formField(form,"PASSWORD",entry("Your password",true));}else if(page=="Driver login"){fields[0]=formField(form,"DRIVER ID",entry("For example 101"));fields[1]=formField(form,"PASSWORD",entry("Your password",true));}else fields[0]=formField(form,"ADMIN PASSWORD",entry("Admin password",true));addRow(root,form);GtkWidget*b=button(page=="Create account"?"Create account":"Continue");if(page=="Passenger login")g_signal_connect(b,"clicked",G_CALLBACK(loginPassenger),fields);else if(page=="Driver login")g_signal_connect(b,"clicked",G_CALLBACK(loginDriver),fields);else if(page=="Admin login")g_signal_connect(b,"clicked",G_CALLBACK(adminLogin),fields[0]);else g_signal_connect(b,"clicked",G_CALLBACK(registerPassenger),fields);addRow(root,b);}
 else if(page=="Passenger dashboard"){User*u=app.user();if(!u){route("Welcome");return;}std::string welcome="Good day, "+u->getName();addRow(root,label(welcome.c_str(),"24000","#f4f7ff"));addRow(root,label("Where would you like to go?","13000","#91a3bd"));GtkWidget*hero=card("Ready when you are","Choose a vehicle, compare drivers, and confirm your ride in a few steps.");GtkWidget*b=button("＋   Book a ride");g_signal_connect(b,"clicked",G_CALLBACK(rideDialog),nullptr);addRow(hero,b);addRow(root,hero);GtkWidget*grid=gtk_grid_new();gtk_grid_set_column_spacing(GTK_GRID(grid),12);const char*acts[]={"Ride history","My profile","Log out"};const char*routes[]={"Ride history","My profile","Welcome"};for(int i=0;i<3;i++){GtkWidget*x=button(acts[i]);g_signal_connect_swapped(x,"clicked",G_CALLBACK(route),(gpointer)routes[i]);gtk_grid_attach(GTK_GRID(grid),x,i,0,1,1);}addRow(root,grid);}
 else if(page=="Ride history"){viewRides();return;}else if(page=="My profile"){viewProfile();return;}
 else if(page=="Driver dashboard"){Driver*d=app.driver();if(!d){route("Welcome");return;}std::ostringstream stats;stats<<d->getTrips()<<" rides   ·   Rs. "<<std::fixed<<std::setprecision(0)<<d->getEarned()<<" earned   ·   "<<std::setprecision(1)<<d->getRating()<<" / 5 rating";addRow(root,label((std::string("Welcome, ")+d->getName()).c_str(),"24000","#f4f7ff"));addRow(root,card("Driver overview",stats.str().c_str()));std::ostringstream profile;profile<<*d;addRow(root,label(profile.str().c_str(),"12000","#5fe0c0"));GtkWidget*b=button(d->isAvailable()?"Go offline":"Go online");g_signal_connect(b,"clicked",G_CALLBACK(toggleDriver),nullptr);addRow(root,b);GtkWidget*out=button("Log out");g_signal_connect(out,"clicked",G_CALLBACK(logout),nullptr);addRow(root,out);}
 else if(page=="Admin dashboard"){addRow(root,label("System overview","24000","#f4f7ff"));std::ostringstream a;a<<app.getUsers().size()<<" registered passengers";std::ostringstream b;b<<app.getDrivers().size()<<" drivers in the fleet";std::ostringstream c;c<<app.getRides().size()<<" rides completed";addRow(root,card("Passengers",a.str().c_str()));addRow(root,card("Drivers",b.str().c_str()));addRow(root,card("Ride activity",c.str().c_str()));GtkWidget*list=gtk_box_new(GTK_ORIENTATION_VERTICAL,8);addRow(list,label("FLEET","10000","#91a3bd"));for(const Driver&d:app.getDrivers()){std::ostringstream s;s<<d;addRow(list,label(s.str().c_str()));}addRow(root,list);GtkWidget*out=button("Log out");g_signal_connect(out,"clicked",G_CALLBACK(logout),nullptr);addRow(root,out);}
 setView(root);}
static void navClick(GtkWidget*,gpointer p){route((const char*)p);}
int main(int argc,char**argv){gtk_init(&argc,&argv);window=gtk_window_new(GTK_WINDOW_TOPLEVEL);gtk_window_set_title(GTK_WINDOW(window),"SmartRide | Ride booking & management");gtk_window_set_default_size(GTK_WINDOW(window),1100,720);gtk_window_set_position(GTK_WINDOW(window),GTK_WIN_POS_CENTER);g_signal_connect(window,"destroy",G_CALLBACK(gtk_main_quit),nullptr);
 GtkCssProvider*css=gtk_css_provider_new();const char*style="window { background: #0b1220; color: #dce6f5; font-family: 'DejaVu Sans'; } button { background: #162337; color: #eaf2ff; border: 1px solid #293d58; border-radius: 10px; padding: 9px 16px; } button:hover { background: #20344d; border-color: #5fe0c0; } entry, combobox { background: #111d2e; color: #f4f7ff; border: 1px solid #2a3c55; border-radius: 8px; padding: 10px; } #card { background: #111d2e; border: 1px solid #22334a; border-radius: 14px; } scrolledwindow { background: #0b1220; }";gtk_css_provider_load_from_data(css,style,-1,nullptr);gtk_style_context_add_provider_for_screen(gdk_screen_get_default(),GTK_STYLE_PROVIDER(css),GTK_STYLE_PROVIDER_PRIORITY_APPLICATION);
 GtkWidget*outer=gtk_box_new(GTK_ORIENTATION_HORIZONTAL,0);gtk_container_add(GTK_CONTAINER(window),outer);GtkWidget*side=gtk_box_new(GTK_ORIENTATION_VERTICAL,14);gtk_widget_set_size_request(side,230,-1);gtk_container_set_border_width(GTK_CONTAINER(side),22);gtk_widget_set_name(side,"sidebar");addRow(side,label("SMART\nRIDE","24000","#5fe0c0"));addRow(side,label("BOOKING & MANAGEMENT","9000","#91a3bd"));const char*menu[]={"Home","Passenger login","Create account","Driver login","Admin login"};const char*dest[]={"Welcome","Passenger login","Create account","Driver login","Admin login"};for(int i=0;i<5;i++){GtkWidget*b=button(menu[i]);g_signal_connect(b,"clicked",G_CALLBACK(navClick),(gpointer)dest[i]);addRow(side,b);}statusLabel=gtk_label_new("Welcome to SmartRide");gtk_label_set_line_wrap(GTK_LABEL(statusLabel),TRUE);gtk_widget_set_halign(statusLabel,GTK_ALIGN_START);gtk_box_pack_end(GTK_BOX(side),statusLabel,FALSE,FALSE,0);gtk_box_pack_start(GTK_BOX(outer),side,FALSE,FALSE,0);
 GtkWidget*scroll=gtk_scrolled_window_new(nullptr,nullptr);gtk_scrolled_window_set_policy(GTK_SCROLLED_WINDOW(scroll),GTK_POLICY_NEVER,GTK_POLICY_AUTOMATIC);gtk_box_pack_start(GTK_BOX(outer),scroll,TRUE,TRUE,0);content=gtk_box_new(GTK_ORIENTATION_VERTICAL,14);gtk_container_set_border_width(GTK_CONTAINER(content),26);gtk_container_add(GTK_CONTAINER(scroll),content);route("Welcome");gtk_widget_show_all(window);gtk_main();return 0;}
