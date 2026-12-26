#!/bin/bash
# Voraussetzungen: JDK, python3, Android build-tools (BT) und android.jar (AJ)
set -e; cd "$(dirname "$0")"
: "${BT:?Pfad zu den Android build-tools setzen}" "${AJ:?Pfad zu android.jar setzen}" "${KS_PASS:?Passwort des Signierschlüssels setzen}"
python3 web.py
$BT/aapt2 compile --dir res -o build/res.zip
$BT/aapt2 link -o build/a.apk -I $AJ --manifest AndroidManifest.xml -A build/assets build/res.zip
mkdir build/cls; javac -nowarn --release 11 -cp $AJ -d build/cls src/de/notizbuecher/app/*.java
$BT/d8 --release --min-api 24 --lib $AJ --output build $(find build/cls -name '*.class')
(cd build && zip -q a.apk classes.dex)
$BT/zipalign -f 4 build/a.apk build/b.apk
[ -f schluessel.jks ] || keytool -genkeypair -keystore schluessel.jks -storepass "$KS_PASS" -alias app -keyalg RSA -keysize 2048 -validity 12000 -dname "CN=Notizbuecher"
$BT/apksigner sign --ks schluessel.jks --ks-pass "pass:$KS_PASS" --out Notizbuecher.apk build/b.apk
$BT/apksigner verify --verbose Notizbuecher.apk | head -4
