// Learn more https://docs.expo.io/guides/customizing-metro
const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// OTA bundle jaldi bane: saare core kaam karein.
config.maxWorkers = 4;

module.exports = config;
