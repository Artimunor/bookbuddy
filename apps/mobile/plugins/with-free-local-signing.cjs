const { withEntitlementsPlist } = require("expo/config-plugins");

/**
 * Strips Apple Developer Program–only entitlements (Push Notifications and
 * Associated Domains) so local USB installs work with a free Personal Team
 * Apple ID in Xcode without manual Signing & Capabilities edits.
 */
module.exports = function withFreeLocalSigning(config) {
  return withEntitlementsPlist(config, (next) => {
    delete next.modResults["aps-environment"];
    delete next.modResults["com.apple.developer.associated-domains"];
    return next;
  });
};
