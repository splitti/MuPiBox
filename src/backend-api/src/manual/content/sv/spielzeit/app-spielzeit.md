# Speltid i appar

Tillägg med en egen sida på skärmen, till exempel fotboll eller väder, kan få en egen tid per dag. Speltiden i appar är skild från lyssningstiden ([Dagsgränser](tageslimits.md)), bildtiden och [rutorna med dagsgräns](kachel-limit.md): att använda en app kostar ingen lyssningstid, och att lyssna kostar ingen speltid i appar.

Speltiden i appar gäller för hela boxen. Med [flera användare](../bedienung/mehrere-benutzer.md) delar alla på samma konto; att byta användare fyller inte på det igen.

## Ställa in

I appen under **Speltid**, på kortet **Speltid i appar**:

1. Slå på **Egen daglig gräns för appar**.
2. Kryssa i de appar som ska räknas. Listan visar de installerade tilläggen med en sida på skärmen. Kryssa bara i det som ska begränsas, ingen klocka, ingen NFC och ingen musikstyrning.
3. Fyll i minuterna för varje veckodag (0 till 1440). **0** betyder: obegränsat den dagen.
4. **Spara**.

Som standard är speltiden i appar avstängd. Appar som inte är ikryssade går som förut, utan gräns.

Överst på kortet står hur mycket som är använt i dag, vad som är kvar och hur mycket bonustid som har lagts till i dag.

## Mer tid eller börja om

- **+15 min** och **+30 min** ger bonustid bara för i dag. Flera tryck läggs ihop.
- **Återställ** tar bort den använda tiden och bonustiden för i dag. Minuterna för veckodagarna står kvar.

Vid midnatt börjar en ny dag med tiden för den veckodagen. Gårdagens bonustid försvinner.

**Häv spärr** bland [snabbåtgärderna](schlaftimer.md) släpper fram de ikryssade apparna under en vilotid, men inte längre än speltiden i appar. Till det finns bonustiden.

## Vad barnet ser

- Tiden går bara medan en ikryssad app är öppen på skärmen. Boxen mäter den själv.
- När dagens tid är slut stängs appen och skärmen visar ”Speltiden i appar är slut för i dag.” Pilen uppe till vänster leder tillbaka.
- Under en [vilotid](ruhezeiten.md) eller efter **Vila nu** ([snabbåtgärder](schlaftimer.md)) öppnas de ikryssade apparna inte. En app som är igång stängs. Skärmen visar då ”Den här appen är inte tillgänglig just nu.”
- När skärmen släcks (efter sin inställda tid) slutar räkningen. När den tänds igen står det ”Den här appen är inte tillgänglig just nu.” Gå tillbaka med pilen uppe till vänster och öppna appen igen.
- Ikryssade appar öppnas bara på boxens egen skärm, inte via fjärråtkomst till skärmen.

## Bra att veta

- Medan en app är igång sparar boxen läget på SD-kortet ungefär var 30:e sekund, och när den stängs. Utan app igång skriver den ingenting. Om strömmen går fattas högst de sista 30 sekunderna.
- Efter en omstart räknar boxen vidare från det sparade läget.
- Med [Home Assistant](../netzwerk/home-assistant.md) ser du dagens speltid i appar och ger bonustid eller nollställer, om Home Assistant har rätt till det.
- Det här är ingen spärr för vilka program som helst: det som räknas är tillägg som öppnar sin sida via boxens skärm.
