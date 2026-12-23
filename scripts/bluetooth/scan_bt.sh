#!/bin/bash
#
# Searches for Bluetooth devices for about ten seconds and prints them the way "hcitool scan" did: a first line
# "Scanning ...", then one line "<TAB>MAC<TAB>name" for each device (the server reads exactly this).
#
# "hcitool scan" finds classic Bluetooth devices only. A Bluetooth Low Energy device - most remote controls, selfie
# triggers and keyboards of the small kind - never showed up in the list. "bluetoothctl scan on" looks for both.
# Only devices that were seen during this search and have a name are listed (neighbours' beacons have none).
#
# BLUETOOTHCTL can be set to another program (the test does).

BLUETOOTHCTL="${BLUETOOTHCTL:-/usr/bin/bluetoothctl}"
SECONDS_TO_SCAN="${SECONDS_TO_SCAN:-10}"

echo "Scanning ..."

declare -A names
declare -A seen
order=()
started=0

while IFS= read -r line; do
	# (bluetoothctl colours its lines and ends them with a carriage return)
	line=$(printf '%s' "$line" | sed -e 's/\x1b\[[0-9;?]*[A-Za-z]//g' -e 's/\r//g')
	if [[ "$line" == *"Discovery started"* ]]; then
		started=1
		continue
	fi
	if [[ "$line" =~ ^\[(NEW|CHG|DEL)\]\ Device\ ([0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){5})\ (.*)$ ]]; then
		kind="${BASH_REMATCH[1]}"
		mac="${BASH_REMATCH[2]^^}"
		rest="${BASH_REMATCH[4]}"
		[ "$kind" = "DEL" ] && continue
		if [ "$kind" = "NEW" ]; then
			# (a device without a name is shown by its address with dashes: no name)
			if [[ ! "$rest" =~ ^([0-9A-Fa-f]{2}-){5}[0-9A-Fa-f]{2}$ ]] && [ -n "$rest" ]; then
				names[$mac]="$rest"
			fi
		elif [[ "$rest" == "Name: "* ]]; then
			names[$mac]="${rest#Name: }"
		elif [[ "$rest" == "Alias: "* && -z "${names[$mac]}" ]]; then
			alias="${rest#Alias: }"
			[[ "$alias" =~ ^([0-9A-Fa-f]{2}-){5}[0-9A-Fa-f]{2}$ ]] || names[$mac]="$alias"
		fi
		# (the devices the controller knew from before are listed as NEW at the start; what shows up after "Discovery started" - new
		# or with a fresh signal strength - is in reach now)
		if [ "$started" = 1 ] && [ -z "${seen[$mac]}" ]; then
			seen[$mac]=1
			order+=("$mac")
		fi
	fi
done < <(timeout $((SECONDS_TO_SCAN + 5)) "$BLUETOOTHCTL" --timeout "$SECONDS_TO_SCAN" scan on 2>/dev/null)

for mac in "${order[@]}"; do
	name="${names[$mac]}"
	[ -n "$name" ] && printf '\t%s\t%s\n' "$mac" "$name"
done
exit 0
