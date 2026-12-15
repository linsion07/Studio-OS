export type HardwareTransport = 'serial' | 'mqtt' | 'ssh'

export interface HardwareDevice {
  readonly id: string
  readonly label: string
  readonly transport: HardwareTransport
}

export interface HardwareAdapter {
  discover(signal: AbortSignal): Promise<readonly HardwareDevice[]>
  connect(device: HardwareDevice, signal: AbortSignal): Promise<void>
  disconnect(id: string): Promise<void>
}
