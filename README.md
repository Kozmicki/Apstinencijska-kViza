# Apstinencijska kViza

Web aplikacija za pub kvizove: Node.js/Express backend, MongoDB, administratorsko sučelje i korisničko sučelje. Uz web sučelje, isti kviz dostupan je i kroz JSON REST API.

## Pokretanje

Preduvjeti: Node.js 20+ i MongoDB (lokalna instalacija ili MongoDB Atlas).

1. Instalirajte pakete: `npm install`
2. Ako `.env` nije već postavljen, napravite ga iz predloška: `cp .env.example .env`
3. U `.env` postavite `JWT_SECRET` na jedinstven, nasumičan niz od najmanje 32 znaka i promijenite `ADMIN_PASSWORD`.
   Za igre s kotizacijom dodajte i `STRIPE_SECRET_KEY` te `STRIPE_WEBHOOK_SECRET` iz Stripea.
4. Pokrenite MongoDB.
5. Pokrenite aplikaciju: `npm run dev` (razvoj) ili `npm start`.
6. Otvorite `http://localhost:3000`. Za administraciju otvorite `/admin.html`.
   Za pristup s drugog uređaja na istoj Wi-Fi mreži otvorite `http://IP_ADRESA_RAČUNALA:3000`.

Pri prvom pokretanju kreira se početni admin račun iz `ADMIN_USERNAME` i `ADMIN_PASSWORD`, ako u bazi još ne postoji admin. Lozinke korisnika pohranjuju se kao bcrypt hash. `.env` je izuzet iz Gita.
Bootstrap navigacija i prateće skripte poslužuju se lokalno iz instaliranog paketa; aplikacija ne ovisi o CDN-u.

Stripe webhook konfigurirajte na `POST /api/payments/webhook` za događaje `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.expired`, `refund.updated` i `refund.failed`. `CORS_ORIGIN` mora biti javna osnovna adresa aplikacije kako bi se igrači nakon plaćanja vratili na ispravnu stranicu. Iznos kotizacije unosi se u EUR; besplatne igre zadržavaju kotizaciju od 0 EUR. Plaćene igre koriste Stripe Checkout s kartičnim plaćanjem, a sudjelovanje se otključava tek nakon potvrde uplate putem potpisanog webhooka ili izravne provjere Stripe API-ja. Checkout sesije istječu nakon približno 31 minute. Ako Stripe potvrdi uplatu nakon završetka igre, sustav automatski zatraži povrat i prati njegov ishod.

Pri kreiranju igre administrator može unijeti novčanu nagradu za prvo mjesto i opise nenovčanih nagrada za drugo, treće i Lucky loser mjesto. Nagrade se prikazuju na dostupnim i prijavljenim igrama, rezultatima i stranici igre. Za prve tri nagrade uzimaju se u obzir samo igrači koji su odgovorili na barem jedno pitanje. Izjednačeni na prvom mjestu dijele samo prvu nagradu; nedjeljivi centi ostaju organizatoru. Sljedeći različiti rezultat zauzima drugo mjesto, a svaki izjednačeni igrač na drugom ili trećem mjestu dobiva navedenu nenovčanu nagradu.

Lucky loser je dodatna nenovčana nagrada za pretposljednjeg igrača prema broju odgovorenih pitanja, među igračima koji nisu dobili druge nagrade. Uključeni su i oni bez odgovora. Ako više igrača ima isti broj odgovora kao pretposljednji, administrator odabire jednog od ponuđenih kandidata. Ako nema barem dva prihvatljiva igrača, Lucky loser nagrada se ne dodjeljuje.

Po završetku igre proces aplikacije obračunava nagrade i nastavlja obradu nakon ponovnog pokretanja. Već povezani Stripe Connect računi mogu primiti automatski prijenos prve nagrade, ali povezivanje se više ne nudi u igračkom sučelju. Povezani račun mora moći primati transfere i isplate, a platforma imati dostatno raspoloživo stanje. Prijenos na povezani Stripe račun nije potvrda isplate u banku; bankovnu isplatu obrađuje Stripe. Ako račun nije spreman, administrator ručno isplaćuje novčanu nagradu i potvrđuje isplatu; nenovčane nagrade također se uručuju i potvrđuju ručno. Status prijenosa koji zahtijeva provjeru mora se najprije provjeriti u Stripeu kako bi se izbjegla dvostruka isplata. Igre s obračunatim nagradama ostaju spremljene radi evidencije. Webhook treba dodatno primati događaj `transfer.reversed`. Za Connect onboarding putem API-ja u produkciji `CORS_ORIGIN` mora biti javni HTTPS URL.

Prije korištenja nagrada i kotizacija provjerite podršku za konkretan poslovni model izravno sa Stripeom: [Stripeova pravila o zabranjenim i ograničenim djelatnostima](https://stripe.com/en-hr/legal/restricted-businesses).

Pri odjavi prije završetka igre, uključujući odjavu nakon početka, aplikacija uklanja nezavršeni pokušaj i traži povrat cijele kotizacije. Povrat može biti na čekanju; ako ne uspije, igrač se mora obratiti administratoru. Nova prijava i uplata moguće su tek nakon potvrđenog povrata. Već završeni pokušaj nije moguće odjaviti. Pri otvaranju igre aplikacija dodatno provjerava uplate i povrate na čekanju izravno kod Stripea. Webhook je i dalje potreban, osobito za obradu uplata i povrata kada igrač nije na stranici. Stripe ne može poslati webhook izravno na `localhost`: za lokalno testiranje instalirajte Stripe CLI, pokrenite `stripe listen --forward-to localhost:3000/api/payments/webhook` i lokalni potpisni ključ koji CLI prikaže postavite u `STRIPE_WEBHOOK_SECRET` bez dijeljenja ili objavljivanja, pa restartajte aplikaciju. U produkciji postavite javni HTTPS webhook i njegov zasebni potpisni ključ.

Za ponovni pokušaj naplate aplikacija sprema izvorne parametre Checkout zahtjeva i koristi isti Stripe idempotency ključ. Kod ranije započetih pokušaja bez spremljenih parametara traži se postojeća Stripe sesija; ako se ne može pronaći, naplata se ne ponavlja automatski. Administrator tada treba provjeriti zapis uplate iz serverskog dnevnika i Stripe Dashboard, kako bi se izbjegla dvostruka naplata.

## Korištenje

Korisnik može sam otvoriti običan igrački račun na početnoj stranici; javna registracija ne može stvarati administratore. Administratori kroz navigaciju odvojeno upravljaju pitanjima, računima, igrama i pobjednicima. Pri unosu pitanja kategorija je opcionalna; postojeće kategorije nude se kao prijedlozi, a nove se mogu slobodno upisati. Pri kreiranju igre administrator odabire jednu ili više kategorija, a aplikacija nasumično bira pitanja iz njihove unije. Pitanja bez kategorije dostupna su kao „Bez kategorije”. Pitanja i korisničke račune mogu uređivati u svakom trenutku. Igru je moguće mijenjati samo prije početka i prije prijave prvog igrača. Za svaku igru generira se jedinstvena poveznica. Navigacija prikazuje trenutačno prijavljenog korisnika.

Pri kreiranju igre aplikacija odmah odabire nasumična pitanja iz odabranih kategorija i sprema ih kao snimku te igre. Ako traženi broj premašuje broj pitanja u tim kategorijama, igra dobiva sva dostupna pitanja iz njih. Igračima se pitanja i njihove kategorije prikazuju redom, jedno po jedno, a prijavljeni igrači automatski počinju igrati u zakazano vrijeme. Igra završava u zakazano vrijeme plus broj pitanja pomnožen s vremenom po pitanju; primjerice, dvije minute za dva pitanja znače kraj dvije minute nakon početka. Prijava je moguća i nakon početka, ali samo do kraja igre. Administratorski popis igara automatski označava igru završenom po isteku tog roka. Završene igre bez aktivnih naplata i evidencije nagrada moguće je obrisati iz admina; brisanjem se uklanjaju i pripadajući rezultati. Svaki igrač može završiti samo jedan pokušaj; aktivne igre prikazuju se u „Mojim igrama”, a završeni ili istekli pokušaji u zasebnom odjeljku „Rezultati” s nazivom kviza i rezultatom. U administratorskom sučelju rang-liste i pobjednici poredani su po broju točnih odgovora, ne po vremenu; izjednačeni rezultati dijele rang. Pobjedničke rezultate moguće je filtrirati po kategorijama igre. Moguće je preuzeti nasumičan odabrani broj pitanja u CSV-u s kategorijama, ponuđenim i točnim odgovorima. Vrijeme po odgovoru zadaje administrator; zadana vrijednost za novu igru je 40 sekundi. Igrači se mogu odjaviti iz igre prije završetka (što briše njihov rezultat) i promijeniti lozinku u odjeljku „Moj račun”.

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
| `GET` / `POST` | `/api/auth/me/connect` | Igrač | Status i povezivanje Stripe Connect računa |
| `GET` | `/api/games/:code` | Javno | Javni detalji igre, uključujući zakazani završetak, bez odgovora |
| `GET` | `/api/games/:code/leaderboard` | Javno | Rezultati igre |
| `GET` | `/api/games/mine` | Igrač | Aktivne igre i završeni rezultati trenutačnog igrača |
| `GET` | `/api/games/available` | Igrač | Igre u koje se igrač još nije prijavio |
| `POST` | `/api/games/:code/join` | Igrač | Prijava do završetka igre; za igre s kotizacijom traži potvrđenu uplatu |
| `POST` | `/api/games/:code/payment` | Igrač | Kreiranje ili nastavak Stripe Checkout uplate; vraća `checkoutUrl`, a za već potvrđenu uplatu `joined` i `playerUrl` |
| `DELETE` | `/api/games/:code/join` | Igrač | Odjava nezavršenog pokušaja; za plaćene igre vraća `refundStatus` (`refund_pending` ili `refunded`) |
| `GET` | `/api/games/:code/entry` | Igrač | Provjera vlastite prijave i statusa uplate |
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
| `POST` | `/api/admin/games` | Admin | Izrada igre; opcionalno `entryFeeCents`, `firstPrizeCents`, `secondPrize`, `thirdPrize`, `luckyLoserPrize` i `categories` |
| `PATCH` | `/api/admin/games/:id` | Admin | Uređivanje igre prije početka i prijava igrača; kotizacija je u EUR centima |
| `DELETE` | `/api/admin/games/:id` | Admin | Brisanje igre prije početka i prijava igrača |
| `GET` | `/api/admin/games/:code/winners` | Admin | Najbolji završeni rezultati za igru |
| `GET` | `/api/admin/games/:code/prizes` | Admin | Dodijeljene nagrade i kandidati za Lucky loser |
| `POST` | `/api/admin/games/:id/prizes/lucky-loser` | Admin | Odabir izjednačenog kandidata (`userId`) |
| `POST` | `/api/admin/games/:id/prizes/:awardId/manual-paid` | Admin | Potvrda ručne isplate ili uručenja |
| `POST` | `/api/admin/games/:id/prizes/:awardId/retry` | Admin | Ponovni pokušaj nakon odbijanja zbog nedostatnog Stripe stanja |

Pitanja igre kopiraju se u zapis igre pri njezinu stvaranju, pa kasnije uređivanje ili brisanje banke pitanja ne mijenja već kreirani kviz.

Stripe webhook (`POST /api/payments/webhook`) nije zaštićen prijavom igrača; zahtjev se prihvaća isključivo uz valjani Stripe potpis.

Ako se `categories` izostavi ili pošalje kao prazna lista pri izradi igre preko API-ja, pitanja se biraju iz cijele baze. Za uključivanje starijih pitanja bez kategorije u ograničeni izbor koristi se rezervirana vrijednost `__uncategorized__`.

Administratori mogu otvoriti `/admin-api.html` za dokumentaciju ruta, pregled sirovih JSON odgovora i slanje zahtjeva na odabrane admin rute. Konzola ne prihvaća proizvoljne URL-ove, koristi postojeći admin token i traži potvrdu za DELETE zahtjeve.

## Napomena o mrežnom prometu

Web aplikacija ne može ugasiti internet, druge aplikacije ili mrežni promet na uređajima igrača. To se, ako je primjereno i uz obavijest/suglasnost sudionika, može ograničiti samo zasebnom konfiguracijom usmjerivača, upravljanim uređajima ili nadziranim prostorom. Aplikacija provodi vremensko ograničenje odgovora i ne dopušta početak igre prije zakazanog vremena, ali ne može spriječiti korištenje drugog uređaja.
