import { EventEmitter } from 'node:events';
import type { Alert, AssistFrameEvent, AssistSession, AuditLogEntry, CommandStatus, Device } from '@hle/shared';

export interface DomainEvents {
  'audit.created': [AuditLogEntry];
  /** familyId undefined means every session of the user. */
  'session.revoked': [{ userId: string; familyId?: string; reason: string }];
  'user.access_changed': [{ userId: string }];
  'device.online': [{ deviceId: string; hotelId: string | null }];
  'device.offline': [{ deviceId: string; hotelId: string | null }];
  /** TVs changed, gathered over a short window (see DEVICE_PUBLISH_WINDOW_MS). */
  'devices.updated': [Device[]];
  /** A device was removed or re-keyed; its socket must be dropped. */
  'device.revoked': [{ deviceId: string }];
  'alert.changed': [Alert];
  /** An alert was raised, or resolved (by hand or because the condition cleared): notifications go out. */
  'alert.raised': [Alert];
  'alert.resolved': [Alert];
  /** TVs of a hotel, or one TV, must reload their configuration; with neither, every TV. */
  'device.config_changed': [{ hotelId?: string; deviceId?: string }];
  /** New commands are queued for these TVs; connected ones should get them now. */
  'command.dispatch': [{ deviceIds: string[] }];
  /** To the viewers of a remote assistance session. */
  'assist.session': [AssistSession];
  'assist.frame': [AssistFrameEvent];
  'command.updated': [{ batchId: string; commandId: string; deviceId: string; hotelId: string | null; status: CommandStatus }];
}

class TypedEventBus {
  private readonly emitter = new EventEmitter({ captureRejections: true });

  constructor() {
    this.emitter.setMaxListeners(100);
  }

  emit<K extends keyof DomainEvents>(event: K, ...args: DomainEvents[K]): void {
    this.emitter.emit(event, ...args);
  }

  on<K extends keyof DomainEvents>(event: K, listener: (...args: DomainEvents[K]) => void): () => void {
    this.emitter.on(event, listener as (...a: unknown[]) => void);
    return () => this.emitter.off(event, listener as (...a: unknown[]) => void);
  }
}

/** In-process domain event bus. The Socket.IO layer subscribes to fan events out to clients. */
export const eventBus = new TypedEventBus();
