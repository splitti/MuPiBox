#!/bin/sh
# Installs the BLE NFC bridge on the box. Run as root from this folder:  sh install.sh
set -e
cd "$(dirname "$0")"
mkdir -p /opt/mupi-ble-nfc
install -m 755 mupi-ble-nfc-bridge.py /opt/mupi-ble-nfc/mupi-ble-nfc-bridge.py
install -m 755 blereader.py /opt/mupi-ble-nfc/blereader.py
install -m 644 mupi-ble-nfc-bridge.service /etc/systemd/system/mupi-ble-nfc-bridge.service
install -m 644 99-mupi-ble-nfc.rules /etc/udev/rules.d/99-mupi-ble-nfc.rules
if [ ! -f /etc/mupi-ble-nfc.key ]; then
  echo "No /etc/mupi-ble-nfc.key yet. Create one and put the same text into SHARED_KEY of config.h:"
  echo "  python3 -c \"import secrets; print(secrets.token_hex(16))\" > /etc/mupi-ble-nfc.key"
  echo "then:  chmod 600 /etc/mupi-ble-nfc.key && systemctl restart mupi-ble-nfc-bridge"
fi
python3 -I /opt/mupi-ble-nfc/mupi-ble-nfc-bridge.py --selftest
udevadm control --reload-rules
systemctl daemon-reload
systemctl enable --now mupi-ble-nfc-bridge.service
echo "done: journalctl -u mupi-ble-nfc-bridge -f"
