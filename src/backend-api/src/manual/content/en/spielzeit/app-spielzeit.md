# App play time

Extensions with a page of their own on the display, football or weather for example, can get a time of their own per day. This app play time is separate from the listening time ([Daily limits](tageslimits.md)), the picture time and the [tiles with a day's limit](kachel-limit.md): using an app costs no listening time, and listening costs no app play time.

The app play time holds for the whole box. With [several users](../bedienung/mehrere-benutzer.md) all of them share the same account; switching the user does not fill it up again.

## Setting it up

In the app under **Playtime**, on the card **App play time**:

1. Switch on **Own daily limit for apps**.
2. Tick the apps that are to count. The list shows the installed extensions with a page on the display. Tick only what is to be limited, no clock, no NFC and no music control.
3. Enter the minutes for each weekday (0 to 1440). **0** means: unlimited on that day.
4. **Save**.

By default the app play time is off. Apps that are not ticked run as before, without a limit.

At the top of the card you see how much is used today, what is left and how much bonus time was added today.

## More time or a fresh start

- **+15 min** and **+30 min** add bonus time for today only. Tapping several times adds up.
- **Reset** clears the time used and the bonus time of today. The minutes of the weekdays stay.

At midnight a new day starts with the time of that weekday. Yesterday's bonus time is gone.

**Lift lock** of the [instant actions](schlaftimer.md) frees the ticked apps during a quiet time, but not beyond the app play time. That is what the bonus time is for.

## What the child sees

- The time runs only while a ticked app is open on the display. The box measures it itself.
- When today's time is used up, the app closes and the display shows "App play time is over for today." The arrow at the top left leads back.
- During a [quiet time](ruhezeiten.md) or after **Quiet now** ([instant actions](schlaftimer.md)) the ticked apps do not open. One that is running closes. The display then shows "This app is not available right now."
- When the display goes dark (after its set time), the counting ends. When it lights up again, it shows "This app is not available right now." Go back with the arrow at the top left and open the app again.
- Ticked apps open only on the display of the box itself, not through remote access to the display.

## Good to know

- While an app runs, the box saves the state on the SD card about every 30 seconds, and when it closes. Without a running app it writes nothing. If the power fails, at most the last 30 seconds are missing.
- After a restart the box counts on from the saved state.
- With [Home Assistant](../netzwerk/home-assistant.md) you see today's app play time and give bonus time or reset it, if Home Assistant has the right to.
- This is no lock for any program: what counts are extensions that open their page through the display of the box.
