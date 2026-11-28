// Adds TripShortcuts.swift (App Intents for GPS trips) to the iOS app target, so Siri,
// Spotlight, Shortcuts and the Action button can start, add a stop to and end a trip.
const fs = require("node:fs");
const path = require("node:path");
const { withDangerousMod, withXcodeProject, IOSConfig } = require("expo/config-plugins");

const FILE = "TripShortcuts.swift";

function withTripShortcuts(config) {
  config = withDangerousMod(config, [
    "ios",
    (config) => {
      const target = path.join(config.modRequest.platformProjectRoot, config.modRequest.projectName, FILE);
      fs.copyFileSync(path.join(__dirname, FILE), target);
      return config;
    },
  ]);
  return withXcodeProject(config, (config) => {
    const project = config.modResults;
    const group = config.modRequest.projectName;
    if (!project.hasFile(`${group}/${FILE}`)) {
      IOSConfig.XcodeUtils.addBuildSourceFileToGroup({ filepath: `${group}/${FILE}`, groupName: group, project });
    }
    return config;
  });
}

module.exports = withTripShortcuts;
