export type Scenario = 'normal' | 'empty' | 'offline' | 'locked' | 'sensor' | 'failure';
export type Zone = { id: number; name: string; plant: string; location?: string; moisture: number | null; threshold: number; mode: 'auto' | 'manual'; pump: 'idle' | 'running'; lastWatered: string | null; pulseSeconds: number; soakSeconds: number; maxPulses: number };
export type Reading = { timestamp: string; zoneId: number; moisture: number | null; temperature: number; humidity: number; light: number };
export type GardenAlert = { id: string; severity: 'warning' | 'critical' | 'info'; title: string; description: string; timestamp: string; acknowledged: boolean; resolvedAt?: string | null; condition?: string };
export type Activity = { id: string; timestamp: string; zoneId: number | null; message: string; status: 'success' | 'failed' | 'info' };
export type Garden = { device: { id: string; online: boolean; armed: boolean; waterOk: boolean; lastSeen: string }; environment: { temperature: number | null; humidity: number | null; light: number | null }; zones: Zone[]; alerts: GardenAlert[]; activities: Activity[] };
export type Command = { id: string; zoneId: number; action: 'water' | 'stop'; status: 'pending' | 'running' | 'completed' | 'failed'; message?: string };
export type ZoneConfig = Pick<Zone, 'name' | 'plant' | 'threshold' | 'mode' | 'pulseSeconds' | 'soakSeconds' | 'maxPulses'> & { location: string };
