const { execFileSync } = require('child_process');
const path = require('path');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const appName = `${context.packager.appInfo.productFilename}.app`;
  const appPath = path.join(context.appOutDir, appName);

  try {
    execFileSync('xattr', ['-cr', appPath], { stdio: 'inherit' });
  } catch {
    // Ignore if xattr is unavailable or no attributes exist
  }

  // Ad-hoc sign when no Apple Developer ID certificate is configured so arm64/macOS 12+ launches cleanly
  if (!process.env.CSC_LINK && !process.env.CSC_NAME) {
    try {
      execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' });
    } catch (err) {
      console.warn('[afterPack] Ad-hoc codesign skipped:', err.message);
    }
  }
};
