module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    env: {
      production: {
        // console.error stays so real failures, such as ad errors, can be read with `adb logcat`
        plugins: [['transform-remove-console', { exclude: ['error'] }]],
      },
    },
  };
};
