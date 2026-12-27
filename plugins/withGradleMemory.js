const { withGradleProperties } = require('@expo/config-plugins');

module.exports = function withGradleMemory(config) {
  return withGradleProperties(config, (config) => {
    const settings = {
      'org.gradle.jvmargs':
        '-Xmx4g -XX:MaxMetaspaceSize=1g -XX:+HeapDumpOnOutOfMemoryError -Dfile.encoding=UTF-8',
      'org.gradle.parallel': 'false',
      'org.gradle.workers.max': '2',
      'org.gradle.caching': 'true',
    };

    for (const [key, value] of Object.entries(settings)) {
      const existing = config.modResults.find(
        (item) => item.type === 'property' && item.key === key
      );

      if (existing) {
        existing.value = value;
      } else {
        config.modResults.push({
          type: 'property',
          key,
          value,
        });
      }
    }

    return config;
  });
};