/**
 * CANTO Health Tech - Zoho Catalyst Authentication Helper (.cjs)
 * Retrieves a fresh OAuth access token from the authenticated Catalyst CLI session or provided token.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');

function findCliModulePath() {
    const npxCacheDir = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'npm-cache', '_npx');
    if (fs.existsSync(npxCacheDir)) {
        const hashes = fs.readdirSync(npxCacheDir);
        for (const hash of hashes) {
            const candidate = path.join(npxCacheDir, hash, 'node_modules', 'zcatalyst-cli');
            if (fs.existsSync(candidate)) {
                return candidate;
            }
        }
    }
    try {
        return path.dirname(require.resolve('zcatalyst-cli/package.json'));
    } catch (e) {
        throw new Error('zcatalyst-cli not found in npm cache or global modules. Ensure zcatalyst-cli is installed or cached.');
    }
}

async function getAccessToken(passedToken) {
    const cliPath = findCliModulePath();
    const Credential = require(path.join(cliPath, 'lib', 'authentication', 'credential')).default;

    let tokenObj = null;

    if (passedToken) {
        tokenObj = passedToken;
    } else if (process.env.CATALYST_TOKEN) {
        tokenObj = process.env.CATALYST_TOKEN.trim();
    } else {
        const configPath = path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'zcatalyst-cli-nodejs', 'Config', 'zcatalyst-cli-v1.json');
        if (!fs.existsSync(configPath)) {
            throw new Error(`Catalyst CLI config not found at ${configPath}. Please run 'npx zcatalyst-cli login' first.`);
        }
        const configData = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        const activeDc = (configData.active_dc || 'in').toLowerCase();
        const dcConfig = configData[activeDc];
        if (!dcConfig || !dcConfig.credential) {
            throw new Error(`No credential found for active DC '${activeDc}' in ${configPath}.`);
        }
        tokenObj = Credential.decrypt(dcConfig.credential);
    }

    Credential.init(tokenObj);
    const accessToken = await Credential.getAccessToken();
    return accessToken;
}

if (require.main === module) {
    const args = process.argv.slice(2);
    let tokenArg = null;
    for (let i = 0; i < args.length; i++) {
        if (args[i] === '--token' && args[i + 1]) {
            tokenArg = args[i + 1];
            break;
        }
    }

    getAccessToken(tokenArg)
        .then(token => {
            process.stdout.write(token.trim());
        })
        .catch(err => {
            process.stderr.write('Error: ' + err.message + '\n');
            process.exit(1);
        });
}

module.exports = { getAccessToken };
