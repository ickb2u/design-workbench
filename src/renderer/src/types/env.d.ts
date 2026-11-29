import type { WorkbenchBridgeApi } from '../../../shared/bridgeApi'

declare global {
  interface Window {
    workbenchApi?: WorkbenchBridgeApi
  }
}
