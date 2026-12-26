#!/bin/bash
read -r -p "Paste the audience screen link: " URL
open -na "Google Chrome" --args --kiosk --autoplay-policy=no-user-gesture-required --user-data-dir="$(mktemp -d)" "$URL"
