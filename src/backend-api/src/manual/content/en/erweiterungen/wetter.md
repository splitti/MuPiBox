# Weather

The extension **Weather** shows the weather of a place as **dials** on the display: temperature, humidity, wind speed, wind direction, air pressure and rainfall. It sets up nothing on the box; the box gets the values from the internet.

## Setting it up

1. Install the extension under **Settings › System › Extensions** ([Installing and managing](installieren.md)).
2. Under **Settings**, open the page **Weather** and search for the name of your place under **Place**. Tap a result.

Once a place is chosen, the display shows the tab **Weather** at the top. A tap on it opens the dials: always two side by side, and a swipe brings the next ones. The back button in the title bar closes them again.

## Settings

The settings are on a page of their own, **Weather**, under **Settings**, in four cards: **Weather server and place**, **Refresh** (a display only), **Units** and **Look of the dials**.

| Setting | Effect |
| --- | --- |
| **Weather server** | **Open-Meteo** and the **DWD** provide measured values of the last 24 hours and gusts; the DWD (via Bright Sky) is valid for places in Germany and takes the nearest weather station. With **MET Norway (yr.no)** and **SMHI** (Sweden, valid for places in northern Europe) they are values of the weather model; the rain there is the forecast for the next 24 hours |
| **Place** | search for the name and tap a result |
| **Refresh** | not a setting, only a display: when the box last got new values and when the weather server will deliver the next ones |
| **Temperature** | °C or °F |
| **Rain** | mm or inches |
| **Air pressure** | hPa, inHg, mb or kPa |
| **Wind speed** | km/h, m/s, mph or knots |
| **Order of the dials** | take a dial by its handle and move it to another place |
| **Frame**, **Background**, **Pointer shape**, **Pointer colour**, **Knob** and **Knob colour** | the [look of the dials](#look-of-the-dials) |

## The rain dial

The rain dial shows two values in two displays, like the wind direction: **last 24h** (what fell in the last 24 hours) and **next 24h** (what is forecast for the next 24 hours). The pointer shows the last 24 hours, and the scale is wide enough for the larger of the two. **MET Norway** and **SMHI** have only the forecast; the box then takes the last 24 hours from **Open-Meteo**. If that cannot be reached, a dash stands there and the pointer shows the next 24 hours.

## The forecast (SMHI only)

With **SMHI** as the weather server, a tap on a dial opens the **forecast of the next ten days**: a page with the tabs **Table**, **Temperature**, **Precipitation**, **Wind** and **Radar**. Which tab opens first depends on the dial: the temperature dial opens the temperature chart, the rain dial the precipitation chart, the two wind dials the wind chart, humidity and pressure the table. The **✕** at the top right goes back to the dials.

- **Table:** as on the page of SMHI one line for each day, in the middle of the page: the weather symbol, the lowest and the highest temperature, the wind (gusts in brackets, a compass point and an arrow for where it blows to), the precipitation (a range in millimetres with the chance of rain) and the times of sunrise and sunset. A tap on a day shows its hours (symbol, temperature, precipitation, wind, humidity, pressure), **Open all** shows every day. The range of the precipitation is an estimate from the values of the model; it can differ from the number on the page of SMHI.
- **Charts:** time runs to the right, a swipe sideways shows the later days. The temperature is a line with the highest and lowest value of each day, the precipitation is bars, the wind a line for the speed and a dashed one for the gusts, with arrows at the top for the direction.
- **Radar:** a map of OpenStreetMap with the rain radar of SMHI over it and a red dot for your place. The map runs up to the top edge, the tabs float over it. The film shows the last three hours (a picture every 5 minutes) and then, with “Forecast” in the title and a blue line as “now”, the rain expected for the next day and a half (a picture an hour). This is not a radar forecast of SMHI but the rain of the SMHI point forecast on a grid of 15 × 21 places over all of Scandinavia (54–69° N, 5–26° E, about 85 km apart, the same for every place), drawn coarse and soft; the map can be moved to the north and south; the box fetches it once an hour, the first time it takes a few seconds to a minute. The map follows the weather map of SMHI: the rain runs from blue (0.2 mm an hour) over green and yellow to red and dark red (10 mm and more); in the forecast the clouds (high, medium, low) lie under it in shades of grey, dashes over the rain stand for rain, snowflakes for snow and both for sleet. The colours of the SMHI radar are put on the steps of this legend. The button **i** opens the legend. At the bottom, as on the page of SMHI, is a slider with the day and time of the picture: dragging it shows the other pictures (and stops the film), the button on the right starts and stops it. **+** and **−** zoom the map, a swipe moves it, ◎ goes back to the place. The box fetches the map and the radar pictures from the internet and keeps the tiles for a week; without the internet the map stays empty.
- The first days are hourly, then in steps of 3, 6 and 12 hours (the precipitation is the amount per step).
- The units are the chosen ones (°C or °F, mm or inch, km/h, m/s, mph or knots, hPa ...), the days are written in the language of the box.

With the other weather servers a tap on a dial opens nothing. For a place outside the area of SMHI the page says that there is no forecast.

## Language

All texts of the weather view on the display (the names of the dials, the compass points, “last 24h” and “next 24h”, the line at the bottom) are in the language of the box, the one you set for the box. When the language changes, it applies the next time the weather view is opened.

## When there are new values

The weather servers give new values only at fixed intervals, so the refresh cannot be set. The box asks again only when the server promises a new answer:

| Weather server | New values | Time shown |
| --- | --- | --- |
| **MET Norway (yr.no)** | about every 30 minutes. The values are hourly model values; the box counts them over to the current minute, so the pointers move between the full hours too | the time of the place, not that of the box |
| **DWD (Germany)** | every 10 minutes. Measured values of the nearest station of the German weather service, via [Bright Sky](https://brightsky.dev); they arrive a few minutes late. Which station it is and how far away it lies is shown on the settings page and at the bottom of the weather page | the time of the place (Germany) |
| **SMHI** | about every hour. Also hourly model values, counted over to the current minute | the time of the place, not that of the box |
| **Open-Meteo** | every 15 minutes, after the full quarter of an hour | the time of the place |

At the bottom of the weather view you see **Last update** and **Next**, and on the settings page in the card **Refresh**. The open view asks the box every minute; the dials are drawn again only when a value has changed.

Both weather servers are free and need no account. The box asks them with the coordinates of the chosen place.

## Look of the dials

The dials are drawn by the **SteelSeries** library, and the names of the frames and backgrounds are those of its developers. With no choice made, the dials look as they always did: frame **Metal**, background **Beige**, pointer shape **1**, pointer colour **Red**, knob **Metal** in **Silver**. You choose in the card **Look of the dials**. You can change several settings one after the other without the display rebuilding itself each time: only **Apply changes** makes it load again and open the weather view again. The change applies the next time you open the weather view.

**Frame:** Black Metal, Metal, Shiny Metal, Brass, Steel, Chrome, Gold, Anthracite, Tilted Gray, Tilted Black and Glossy Metal.

![The 11 frames](weather-frames.png)

**Background:** Dark Gray, Satin Gray, Light Gray, White, Black, Beige, Brown, Red, Green, Blue, Anthracite, Mud, Punched Sheet, Carbon, Stainless, Brushed Metal, Brushed Stainless and Turned.

![The 18 backgrounds](weather-backgrounds.png)

**Pointer shape:** 16 shapes, from **1** to **16**. It applies to the round dials; the wind direction keeps its two pointers, a red one for the current value and a blue one for the mean.

![The 16 pointer shapes](weather-pointers.png)

**Pointer colour:** Red, Green, Blue, Orange, Yellow, Cyan, Magenta, White, Gray, Black, Raith, Jug Green and Green LCD.

![The 13 pointer colours](weather-colours.png)

**Knob** and **Knob colour:** the knob in the middle of the dial, **Standard** or **Metal**, in **Black**, **Brass** or **Silver**.

![The knobs](weather-knobs.png)

## If no weather appears

- Is a **place** chosen? Without one there is no **Weather** tab.
- The place search and the values need the internet.
- Is the extension switched on under **Settings › System › Extensions**?
