import { DurableObject } from 'cloudflare:workers';

export class WorkbenchRunner extends DurableObject {
  async fetch() {
    const { container } = this.ctx;
    if (!container) return new Response('Parser container is unavailable', { status: 503 });
    if (!container.running) {
      container.start({
        image: container.images.parser,
        instance: 'standard-2',
        enableInternet: true,
        entrypoint: ['python', '-m', 'dota_inhouse.workbench', '--url', this.env.WORKBENCH_ORIGIN, '--idle-exit', '30'],
        env: {
          WORKBENCH_TOKEN: this.env.WORKBENCH_TOKEN,
          ...(this.env.INHOUSE_IDENTITY_KEY ? { INHOUSE_IDENTITY_KEY: this.env.INHOUSE_IDENTITY_KEY } : {}),
          PYTHONUNBUFFERED: '1',
        },
      });
    }
    await container.setInactivityTimeout(12 * 60 * 1000);
    return new Response(null, { status: 202 });
  }
}
