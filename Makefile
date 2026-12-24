# Copyright (c) 2026 Jeremy Hahn
# Copyright (c) 2026 Automate The Things, LLC
#
# This file is part of qrdb-console.
#
# qrdb-console is dual-licensed:
#
# 1. GNU Affero General Public License v3.0 (AGPL-3.0)
#    See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html
#
# 2. Commercial License
#    Contact licensing@automatethethings.com for commercial licensing options.
#
# qrdb-console: the web UI and desktop GUI front end of go-qrdb. Every target
# comes from build/web.mk (handbook software/conventions/gui-projects.md) and
# runs in the toolchain image pinned by scripts/tool-pins.sh.

WEB_NAME := qrdb-console
WEB_UNITS := cmd/qrdb/frontend:qrdb-console

# go-qrdb publishes no @qrdb/sdk release asset yet, and the frontend imports
# it throughout, so the unit cannot install or build from this repository
# alone until it does.
WEB_SKIP.qrdb-console := core-sdk-unpublished

include build/web.mk
