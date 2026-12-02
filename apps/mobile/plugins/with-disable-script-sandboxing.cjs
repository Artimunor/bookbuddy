const { withXcodeProject } = require("expo/config-plugins");

/**
 * Xcode 15+ enables User Script Sandboxing by default, which blocks
 * React Native / CocoaPods shell build-phase scripts from writing into DerivedData.
 */
module.exports = function withDisableScriptSandboxing(config) {
  return withXcodeProject(config, (next) => {
    const configs = next.modResults.pbxXCBuildConfigurationSection();
    for (const entry of Object.values(configs)) {
      if (entry && typeof entry === "object" && entry.buildSettings) {
        if ("ENABLE_USER_SCRIPT_SANDBOXING" in entry.buildSettings) {
          entry.buildSettings.ENABLE_USER_SCRIPT_SANDBOXING = "NO";
        }
      }
    }
    return next;
  });
};
