#!/bin/bash
#
# Builds BlueZ 5.82's bluetoothd with avrcp-browse.patch and runs it instead of the system's (a systemd drop-in; the system's file is
# not touched). With it the box can read the play queue of an Android phone (the Handy-Stream extension shows it).
#   sudo bash install.sh          build and switch on
#   sudo bash install.sh --remove switch off (the system's bluetoothd runs again)
# Bluetooth restarts: connected devices disconnect and the phone has to be connected again by hand.
set -e
DROPIN=/etc/systemd/system/bluetooth.service.d/patched.conf
BIN=/usr/local/libexec/bluetooth/bluetoothd-patched
if [ "$1" = "--remove" ]; then
	rm -f "${DROPIN}" "${BIN}"
	systemctl daemon-reload
	systemctl restart bluetooth
	echo "the system's bluetoothd runs again"
	exit 0
fi
[ "$(id -u)" = 0 ] || { echo "run as root (sudo)" >&2; exit 1; }
HERE=$(cd "$(dirname "$0")" && pwd)
WORK=$(mktemp -d)
trap 'rm -rf "${WORK}"' EXIT
DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends build-essential pkg-config libglib2.0-dev libdbus-1-dev libudev-dev libreadline-dev libical-dev
cd "${WORK}"
curl -fsSL -o bluez.tar.xz https://www.kernel.org/pub/linux/bluetooth/bluez-5.82.tar.xz
# (the sum kernel.org publishes for this file, sha256sums.asc: a changed or broken download is not built)
echo "0739fa608a837967ee6d5572b43fb89946a938d1c6c26127158aaefd743a790b  bluez.tar.xz" | sha256sum -c --quiet -
tar xf bluez.tar.xz
cd bluez-5.82
patch -p1 <"${HERE}/avrcp-browse.patch"
./configure --prefix=/usr --sysconfdir=/etc --localstatedir=/var --libexecdir=/usr/libexec --enable-experimental --disable-manpages --disable-cups \
	--disable-mesh --disable-midi --disable-client --disable-tools --disable-monitor --disable-obex --disable-test --disable-systemd --disable-udev \
	--with-udevdir=/usr/lib/udev
make -j"$(nproc)"
install -D -m 755 src/bluetoothd "${BIN}"
mkdir -p "$(dirname "${DROPIN}")"
printf '[Service]\nExecStart=\nExecStart=%s --noplugin=sap\n' "${BIN}" >"${DROPIN}"
systemctl daemon-reload
systemctl restart bluetooth
echo "done: bluetoothd runs patched. Connect the phone again; the queue shows on the Handy page."
