# Copyright 2026 Jeremy Hahn
# SPDX-License-Identifier: Apache-2.0
#
# qrdb-console: the web UI and desktop GUI front end of go-qrdb. Every target
# comes from build/web.mk (handbook software/conventions/gui-projects.md) and
# runs in the toolchain image pinned by scripts/tool-pins.sh.

WEB_NAME := qrdb-console
WEB_UNITS := cmd/qrdb/frontend:qrdb-console

include build/web.mk
