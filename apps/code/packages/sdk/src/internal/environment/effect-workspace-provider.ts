import { WorkspaceProvider } from "@mdevs/mai-core/workspace/provider"
import { Workspace } from "@mdevs/mai-schema/workspace"

export const Binding = Workspace.Binding
export type Binding = Workspace.Binding

export const Error = Workspace.ProviderError
export type Error = Workspace.ProviderError

export const ProviderNotFound = Workspace.ProviderNotFound
export type ProviderNotFound = Workspace.ProviderNotFound

export type HostIdentity = WorkspaceProvider.HostIdentity
export type Interface = WorkspaceProvider.Interface

export const define = WorkspaceProvider.define
