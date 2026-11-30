#!/bin/bash
#
# "album": the box switches itself off after the album ("Nach dem Album ausschalten", albumstop.sh) - the reason for
# mupi_shutdown.sh, which then plays no goodbye sound (mupibox.quietShutdown). Any other call is a switch-off by hand.
[ "$1" = album ] && echo album > /run/mupibox-shutdown-reason 2>/dev/null

systemctl stop mupi_startstop # (systemctl, not service: for stop, service asks every socket unit of the system first - 2.3 s)
systemctl --no-block stop mupi_powerled # (--no-block: the LED's goodbye animation takes about 2 s and runs on while the box shuts down)
poweroff