# Apstinencijska kViza

Web aplikacija za pub kvizove: Node.js/Express backend, MongoDB, administratorsko sučelje i korisničko sučelje. Uz web sučelje, isti kviz dostupan je i kroz JSON REST API.

## Pokretanje

Preduvjeti: Node.js 20+ i MongoDB (lokalna instalacija ili MongoDB Atlas).

1. Instalirajte pakete: `npm install`
2. Ako `.env` nije već postavljen, napravite ga iz predloška: `cp .env.example .env`
3. U `.env` postavite `JWT_SECRET` na jedinstven, nasumičan niz od najmanje 32 znaka i promijenite `ADMIN_PASSWORD`.
4. Pokrenite MongoDB.
5. Pokrenite aplikaciju: `npm run dev` (razvoj) ili `npm start`.
6. Otvorite `http://localhost:3000`. Za administraciju otvorite `/admin.html`.
   Za pristup s drugog uređaja na istoj Wi-Fi mreži otvorite `http://IP_ADRESA_RAČUNALA:3000`.

Pri prvom pokretanju kreira se početni admin račun iz `ADMIN_USERNAME` i `ADMIN_PASSWORD`, ako u bazi još ne postoji admin. Lozinke korisnika pohranjuju se kao bcrypt hash. `.env` je izuzet iz Gita.
Bootstrap navigacija i prateće skripte poslužuju se lokalno iz instaliranog paketa; aplikacija ne ovisi o CDN-u.

## Korištenje

Korisnik može sam otvoriti običan igrački račun na početnoj stranici; javna registracija ne može stvarati administratore. Administratori kroz navigaciju odvojeno upravljaju pitanjima, računima, igrama i pobjednicima. Pri unosu pitanja kategorija je opcionalna; postojeće kategorije nude se kao prijedlozi, a nove se mogu slobodno upisati. Pri kreiranju igre administrator odabire jednu ili više kategorija, a aplikacija nasumično bira pitanja iz njihove unije. Pitanja bez kategorije dostupna su kao „Bez kategorije”. Pitanja i korisničke račune mogu uređivati u svakom trenutku. Igru je moguće mijenjati ili obrisati samo prije početka i prije prijave prvog igrača. Za svaku igru generira se jedinstvena poveznica. Navigacija prikazuje trenutačno prijavljenog korisnika.

Pri kreiranju igre aplikacija odmah odabire nasumična pitanja iz odabranih kategorija i sprema ih kao snimku te igre. Ako traženi broj premašuje broj pitanja u tim kategorijama, igra dobiva sva dostupna pitanja iz njih. Igračima se pitanja i njihove kategorije prikazuju redom, jedno po jedno, a prijavljeni igrači automatski počinju igrati u zakazano vrijeme. Igra završava u zakazano vrijeme plus broj pitanja pomnožen s vremenom po pitanju; primjerice, dvije minute za dva pitanja znače kraj dvije minute nakon početka. Prijava je moguća i nakon početka, ali samo do kraja igre. Administratorski popis igara automatski označava igru završenom po isteku tog roka. Završene igre moguće je obrisati iz admina; brisanjem se uklanjaju i pripadajući rezultati. Svaki igrač može završiti samo jedan pokušaj; aktivne igre prikazuju se u „Mojim igrama”, a završeni ili istekli pokušaji u zasebnom odjeljku „Rezultati” s nazivom kviza i rezultatom. U administratorskom sučelju rang-liste i pobjednici poredani su po broju točnih odgovora, ne po vremenu; izjednačeni rezultati dijele rang. Pobjedničke rezultate moguće je filtrirati po kategorijama igre. Moguće je preuzeti nasumičan odabrani broj pitanja u CSV-u s kategorijama, ponuđenim i točnim odgovorima. Vrijeme po odgovoru zadaje administrator; zadana vrijednost za novu igru je 40 sekundi. Igrači se mogu odjaviti iz igre prije završetka (što briše njihov rezultat) i promijeniti lozinku u odjeljku „Moj račun”.

Odbrojavanje i provjera isteka odgovora rade na serveru. Točan odgovor nikad se ne šalje igračevu klijentu. API zapisuje rezultat, uključujući neodgovoreno pitanje kao netočan odgovor, i izlaže ljestvicu rezultata.

### REST API

Zaštićene rute traže zaglavlje `Authorization: Bearer <token>`. Prijava vraća token i javne podatke računa. Vremena su ISO 8601 datumi.

| Metoda | Ruta | Pristup | Namjena |
|---|---|---|---|
| `GET` | `/api/health` | Javno | Provjera rada |
| `POST` | `/api/auth/login` | Javno | Prijava (`username`, `password`) |
| `POST` | `/api/auth/register` | Javno | Izrada običnog igračkog računa (`username`, `password`) |
| `GET` | `/api/auth/me` | Prijavljen | Provjera trenutačnog računa i uloge |
| `PATCH` | `/api/auth/me/password` | Prijavljen | Promjena lozinke (`currentPassword`, `newPassword`) |
| `GET` | `/api/games/:code` | Javno | Javni detalji igre, uključujući zakazani završetak, bez odgovora |
| `GET` | `/api/games/:code/leaderboard` | Javno | Rezultati igre |
| `GET` | `/api/games/mine` | Igrač | Aktivne igre i završeni rezultati trenutačnog igrača |
| `GET` | `/api/games/available` | Igrač | Igre u koje se igrač još nije prijavio |
| `POST` | `/api/games/:code/join` | Igrač | Prijava do zakazanog završetka igre |
| `DELETE` | `/api/games/:code/join` | Igrač | Odjava iz igre i uklanjanje rezultata |
| `GET` | `/api/games/:code/entry` | Igrač | Provjera vlastite prijave |
| `GET` | `/api/games/:code/play` | Igrač | Trenutačno pitanje i rok za odgovor |
| `POST` | `/api/games/:code/answer` | Igrač | Odgovor (`selectedIndex`: `0`–`3`) |
| `GET` | `/api/admin/questions` | Admin | Popis pitanja |
| `GET` | `/api/admin/questions/export?count=10&categories=Povijest&categories=Sport` | Admin | Nasumičan CSV izvoz iz odabranih kategorija; `categories` se može ponoviti |
| `POST` | `/api/admin/questions` | Admin | Dodavanje pitanja (`text`, opcionalno `categories`, `choices` s 4 stavke, `correctIndex`) |
| `PATCH` | `/api/admin/questions/:id` | Admin | Uređivanje pitanja |
| `DELETE` | `/api/admin/questions/:id` | Admin | Brisanje pitanja iz banke pitanja |
| `GET` | `/api/admin/users` | Admin | Popis korisnika |
| `POST` | `/api/admin/users` | Admin | Izrada računa (`username`, `password`, `role`) |
| `PATCH` | `/api/admin/users/:id` | Admin | Uređivanje računa, uloge, statusa ili lozinke |
| `DELETE` | `/api/admin/users/:id` | Admin | Uklanjanje igrača i njegovih prijava/rezultata |
| `GET` | `/api/admin/games` | Admin | Popis igara |
| `GET` | `/api/admin/winners?categories=Povijest` | Admin | Globalni poredak; rezultat i broj pitanja ograničeni su na odabrane kategorije |
| `POST` | `/api/admin/games` | Admin | Izrada igre (`title`, `startsAt`, `questionCount`, `secondsPerQuestion`, opcionalno `categories`) |
| `PATCH` | `/api/admin/games/:id` | Admin | Uređivanje igre prije početka i prijava igrača |
| `DELETE` | `/api/admin/games/:id` | Admin | Brisanje igre prije početka i prijava igrača |
| `GET` | `/api/admin/games/:code/winners` | Admin | Najbolji završeni rezultati za igru |

Pitanja igre kopiraju se u zapis igre pri njezinu stvaranju, pa kasnije uređivanje ili brisanje banke pitanja ne mijenja već kreirani kviz.

Ako se `categories` izostavi ili pošalje kao prazna lista pri izradi igre preko API-ja, pitanja se biraju iz cijele baze. Za uključivanje starijih pitanja bez kategorije u ograničeni izbor koristi se rezervirana vrijednost `__uncategorized__`.

Administratori mogu otvoriti `/admin-api.html` za dokumentaciju ruta, pregled sirovih JSON odgovora i slanje zahtjeva na odabrane admin rute. Konzola ne prihvaća proizvoljne URL-ove, koristi postojeći admin token i traži potvrdu za DELETE zahtjeve.

## Napomena o mrežnom prometu

Web aplikacija ne može ugasiti internet, druge aplikacije ili mrežni promet na uređajima igrača. To se, ako je primjereno i uz obavijest/suglasnost sudionika, može ograničiti samo zasebnom konfiguracijom usmjerivača, upravljanim uređajima ili nadziranim prostorom. Aplikacija provodi vremensko ograničenje odgovora i ne dopušta početak igre prije zakazanog vremena, ali ne može spriječiti korištenje drugog uređaja.
