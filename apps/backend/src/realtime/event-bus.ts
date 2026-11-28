import { EventEmitter } from 'node:events';
import type { AuditLogEntry } from '@hle/shared';

export interface DomainEvents {
  'audit.created': [AuditLogEntry];
  /** familyId undefined means every session of the user. */
  'session.revoked': [{ userId: string; familyId?: string; reason: string }];
  'user.access_changed': [{ userId: string }];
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
