#!/bin/sh
# Chrome starts this file for the Lightwell extension and talks to it over stdin and stdout.
# Written by `taste install chrome`; it only hands over to the taste binary.
exec __TASTE_BIN__ native-host "$@"
