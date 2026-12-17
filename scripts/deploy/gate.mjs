// Who may run the production gate (predeploy.mjs). Wrangler starts the gate for EVERY command that picks the production config —
// also for `wrangler deploy --dry-run` and for `wrangler dev` with an entry path — and cannot say which one it was. So the gate
// itself decides from its environment, before it runs a test, opens a connection or writes a file (OPS-003).
export const MANUAL_VARIABLE = 'FAYZ_PRODUCTION_DEPLOY', MANUAL_VALUE = 'fayz-market-api';

/**
 * 'ci'      Cloudflare Workers Builds of `main`: the normal automatic deploy, unchanged (tests, migrations, build stamp).
 * 'manual'  a person named the Worker in FAYZ_PRODUCTION_DEPLOY: tests and a schema check; a pending migration stops the deploy
 *           instead of being applied, so not even a dry run can write production D1.
 * 'refuse'  everything else: a developer's machine, a local test, GitHub Actions, a build of another branch.
 */
export function gateMode(env) {
  if (env.WORKERS_CI === '1') {
    const branch = env.WORKERS_CI_BRANCH;
    return branch && branch !== 'main' ? { mode: 'refuse', why: `Workers Builds of branch «${branch}»: only main may reach production` } : { mode: 'ci', why: 'Workers Builds, main' };
  }
  if (env[MANUAL_VARIABLE] === MANUAL_VALUE) return { mode: 'manual', why: `${MANUAL_VARIABLE} names the Worker` };
  return { mode: 'refuse', why: 'not a Workers Builds deploy of main and nobody asked for a manual production deploy' };
}
/** Pending migrations are applied by Workers Builds only; FAYZ_AUTO_MIGRATE=0 switches that off there too. */
export const mayMigrate = (mode, env) => mode === 'ci' && env.FAYZ_AUTO_MIGRATE !== '0';

export const refusal = why => `REFUSED: ${why}.
  This is the PRODUCTION config (/wrangler.toml or apps/api --env production). Nothing was run, read or changed.
  Local work:     cd apps/api && npx wrangler dev --config wrangler.toml --local   (or scripts/deploy-qa/local-worker.sh)
  Normal deploy:  push to main — Cloudflare Workers Builds runs this gate (docs/DEPLOYMENT.md)
  By hand, with the owner's approval only: ${MANUAL_VARIABLE}=${MANUAL_VALUE} in front of the deploy command`;
