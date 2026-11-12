import type { TrackingCommand } from '../repositories/trackingRepository'
import { trackingRepository } from '../repositories/trackingRepository'

export class TrackingService {
  get(itemId: string) { return trackingRepository.get(itemId) }
  execute(itemId: string, command: TrackingCommand) { return trackingRepository.command(itemId, command) }
}

export const trackingService = new TrackingService()
