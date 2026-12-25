export interface RuntimeResourceError {
    readonly shipId: string;
    readonly skinId: string;
    readonly mode: string;
    readonly action: string;
    readonly resourcePath: string;
    readonly stage: string;
    readonly errorCode: string;
    readonly timestamp: string;
}

function safeResourcePath(value: unknown): string {
    const path = String(value || '').replaceAll('\\', '/');
    const match = path.match(/(?:^|\/)(assets\/[^?#]+)/i);
    return match ? match[1] : '';
}

export class RuntimeResourceDiagnostics {
    private readonly entries: RuntimeResourceError[] = [];
    private readonly keys = new Set<string>();

    record(context: { shipId: string; skinId: string; mode: string }, event: { action?: string; resourcePath?: string; stage?: string; errorCode?: unknown }): void {
        const entry: RuntimeResourceError = {
            shipId: String(context.shipId || ''), skinId: String(context.skinId || ''), mode: String(context.mode || ''),
            action: String(event.action || 'load'), resourcePath: safeResourcePath(event.resourcePath),
            stage: String(event.stage || 'load'), errorCode: event.errorCode == null ? 'unknown' : String(event.errorCode), timestamp: new Date().toISOString(),
        };
        const key = JSON.stringify([entry.shipId, entry.skinId, entry.action, entry.resourcePath, entry.stage, entry.errorCode]);
        if (this.keys.has(key)) return;
        this.keys.add(key);
        this.entries.push(entry);
        if (this.entries.length > 100) {
            const removed = this.entries.shift()!;
            this.keys.delete(JSON.stringify([removed.shipId, removed.skinId, removed.action, removed.resourcePath, removed.stage, removed.errorCode]));
        }
    }

    export(): readonly RuntimeResourceError[] {
        return [...this.entries];
    }
}
