#!/bin/sh
#
# Tells the OLED display extension that the box updates ($1 = update, $2 = how far in percent, optional) or goes down
# ($1 = shutdown), and draws that picture itself when the extension's driver is not running (it stops with the server, which
# an update and the shutdown end).
# Called by update_progress_display.sh (update, with every step), maintenance_screen.sh (update) and show_goodbye.sh (the
# first thing of a shutdown).
#
# 1. The state goes into /run/mupibox-oled-picture ("update <epoch> <percent>"): the extension's driver, while it runs,
#    shows the picture by itself, with the bar at the percent. It reads the file all the time, and a state older than
#    15 minutes counts for nothing (an update that was cut short). The percent only goes up within one update.
# 2. With no driver running, the picture is drawn with "oled.py --show" (the bar at the percent) and stays on the display.
#    Drawn again when the percent changed - one at a time, the newest state wins; for a shutdown once.
# Nothing happens without the extension (installed and switched on). Never makes the caller wait: ends in 20 seconds.

SLOT="$1"
PCT="$2"
case "${SLOT}" in update | shutdown) ;; *) exit 0 ;; esac
case "${PCT}" in '' | *[!0-9]* | ????*) PCT= ;; esac
[ "${SLOT}" = "update" ] || PCT=
[ -z "${PCT}" ] || [ "${PCT}" -le 100 ] || PCT=100

BASE=/home/dietpi/.mupibox/data/extensions
EXT="${BASE}/oled"
HOLD=/run/mupibox-oled-picture
DRAWN=/run/mupibox-oled-drawn

[ -f "${EXT}/oled.py" ] || exit 0
[ "$(/usr/bin/jq -r '.oled.enabled // false' "${BASE}/state.json" 2>/dev/null)" = "true" ] || exit 0

NOW=$(date +%s)
# (the state is written one call at a time: two steps right after each other run side by side, and the earlier may come last)
# (a lock that cannot be made - a file of another user - is no reason to stop: the calls then run without it)
[ -e "${HOLD}.lock" ] || { : >"${HOLD}.lock" 2>/dev/null && chmod 666 "${HOLD}.lock" 2>/dev/null; }
if ( : >>"${HOLD}.lock" ) 2>/dev/null; then
	exec 8>>"${HOLD}.lock"
	flock -w 5 8
fi
read -r BEFORE_SLOT BEFORE_AT BEFORE_PCT 2>/dev/null <"${HOLD}"
# (another update, or the shutdown after an update: nothing is drawn yet)
case "${BEFORE_AT}" in '' | *[!0-9]*) BEFORE_AT=0 ;; esac
case "${BEFORE_PCT}" in '' | *[!0-9]*) BEFORE_PCT= ;; esac
if [ "${BEFORE_SLOT}" != "${SLOT}" ] || [ $((NOW - BEFORE_AT)) -gt 120 ]; then
	rm -f "${DRAWN}" 2>/dev/null
	BEFORE_PCT=
fi
# (the percent only goes up: the call of an earlier step that comes late, or a call without one - the start of the picture - leaves it;
# 0 is the first step of a new update)
if [ -n "${BEFORE_PCT}" ] && [ "${PCT}" != "0" ] && { [ -z "${PCT}" ] || [ "${PCT}" -lt "${BEFORE_PCT}" ]; }; then
	PCT="${BEFORE_PCT}"
fi
# (an update says 0 % until it says more: the picture of the extension brings a part of the bar filled)
[ "${SLOT}" != "update" ] || [ -n "${PCT}" ] || PCT=0
# (the file is the extension's too: it clears an old state when it starts, and it runs as another user)
[ -e "${HOLD}" ] || { : >"${HOLD}" 2>/dev/null && chmod 666 "${HOLD}" 2>/dev/null; }
echo "${SLOT} ${NOW}${PCT:+ ${PCT}}" >"${HOLD}" 2>/dev/null
exec 8>&-

# the driver runs: it shows the picture by itself
pgrep -f 'oled.py --controller' >/dev/null 2>&1 && exit 0

# no driver: drawn here, one at a time (the lock is not handed on to what is started)
[ -e "${DRAWN}.lock" ] || { : >"${DRAWN}.lock" 2>/dev/null && chmod 666 "${DRAWN}.lock" 2>/dev/null; }
( : >>"${DRAWN}.lock" ) 2>/dev/null || exit 0
exec 9>>"${DRAWN}.lock"
flock -w 20 9 || exit 0
# the newest state is drawn, and again when a newer one came while it was drawn (the picture of a step that is over is not drawn)
for _ in 1 2 3; do
	read -r WANT_SLOT _ WANT_PCT 2>/dev/null <"${HOLD}"
	[ "${WANT_SLOT}" = "${SLOT}" ] || exit 0
	case "${WANT_PCT}" in '' | *[!0-9]*) WANT_PCT= ;; esac
	[ "$(cat "${DRAWN}" 2>/dev/null)" = "${SLOT}${WANT_PCT:+ ${WANT_PCT}}" ] && exit 0
	/usr/bin/timeout 20 /usr/bin/python3 "${EXT}/oled.py" --show "${SLOT}" ${WANT_PCT:+--progress "${WANT_PCT}"} --settings "${BASE}/settings/oled.json" \
		--images "${EXT}/images" --custom "${BASE}/data/oled/images" >/dev/null 2>&1 9>&- \
		&& echo "${SLOT}${WANT_PCT:+ ${WANT_PCT}}" >"${DRAWN}" 2>/dev/null
done
exit 0
