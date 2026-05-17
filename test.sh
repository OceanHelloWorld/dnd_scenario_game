#!/usr/bin/env bash
# Local smoke tests. Run individual blocks; don't run them all at once.
set -euo pipefail

# Replace with your Campaign DB row's page ID
CAMPAIGN_ID="${CAMPAIGN_ID:-paste-row-page-id-here}"

echo "===> startCampaign (local exec)"
ntn workers exec startCampaign --local -d "{\"campaignId\":\"$CAMPAIGN_ID\"}"

# To simulate the button webhook locally, ntn doesn't natively replay POST bodies into webhook handlers.
# Test webhooks against the DEPLOYED worker by clicking the buttons in Notion, then:
#   ntn workers runs list
#   ntn workers runs logs <runId>

# To test webhook code paths LOCALLY without the deploy step, you can stub the handler call
# manually via tsx. Skipping for now to keep MVP scope tight.
