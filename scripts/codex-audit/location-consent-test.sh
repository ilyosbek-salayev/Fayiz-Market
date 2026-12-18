#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
out="artifacts/reports/location-consent/classes"
mkdir -p "$out"
java_bin="${JAVA_HOME:+$JAVA_HOME/bin/}"
"${java_bin}javac" -d "$out" \
  apps/android/shared/java/uz/fayzmarket/app/LocationConsent.java \
  apps/android/shared/java/uz/fayzmarket/app/OriginPolicy.java \
  scripts/codex-audit/LocationConsentTest.java scripts/codex-audit/OriginPolicyTest.java
"${java_bin}java" -cp "$out" uz.fayzmarket.app.LocationConsentTest
"${java_bin}java" -cp "$out" uz.fayzmarket.app.OriginPolicyTest
