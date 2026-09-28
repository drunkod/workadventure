import {
    createJazzSchemas,
    readJazzTextValue,
    type JazzLoadedItem,
    type JazzLoadedList,
    type JazzSchema,
} from "./schema";
import type * as JazzSchemasModule from "./JazzSchemas";
import type { JazzSyncPolicy } from "./JazzSyncPolicy";
import { jazzContextSync } from "./JazzSyncPolicy";

type JazzNotLoaded = {
    $isLoaded: false;
    $jazz: {
        id: string;
        loadingState: string;
    };
};

type JazzRoomDirectoryEntryData = JazzSchemasModule.JazzRoomDirectoryEntryData;
type JazzRoomPermissionModel = JazzSchemasModule.JazzRoomPermissionModel;
type JazzLocalRoomPermissionModel = JazzSchemasModule.JazzLocalRoomPermissionModel;
type JazzRoomTransitionData = JazzSchemasModule.JazzRoomTransitionData;

type JazzDirectoryEntryLike = JazzRoomDirectoryEntryData & {
    $isLoaded?: boolean;
    $jazz: {
        id: string;
        waitForSync?: (options?: unknown) => Promise<void>;
    };
};

type JazzRoomTransitionLike = JazzRoomTransitionData & {
    $isLoaded?: boolean;
    $jazz: {
        id: string;
        loadingState?: string;
        set: (key: string, value: unknown) => void;
        waitForSync?: (options?: unknown) => Promise<void>;
    };
};

type JazzLegacyPointerClaimLike = {
    schemaVersion: 1;
    legacyStorageKey: string;
    worldKey: string;
    roomId: string;
    claimedAt: number;
    $isLoaded?: boolean;
    $jazz: {
        id: string;
        loadingState?: string;
        waitForSync?: (options?: unknown) => Promise<void>;
    };
};

type JazzDirectoryRecordLike = {
    [key: string]: unknown;
    $jazz: {
        set: (key: string, value: unknown) => void;
        waitForSync?: (options?: unknown) => Promise<void>;
    };
};

type JazzAccountRootLike = {
    roomDirectory: JazzDirectoryRecordLike;
    roomTransitions: JazzDirectoryRecordLike;
};

type JazzAccountLike = {
    $jazz: {
        id: string;
        ensureLoaded: (options: unknown) => Promise<{ root: JazzAccountRootLike }>;
    };
};

type JazzContextManagerLike = {
    createContext: (options: {
        sync: {
            peer?: string;
            when: "always" | "never" | "signedUp";
        };
        AccountSchema?: unknown;
    }) => Promise<void>;
    getCurrentValue: () => unknown;
};

type JazzLoadableRoomSchema = JazzSchema & {
    load: (
        id: string,
        options: {
            loadAs: unknown;
            resolve: unknown;
            skipRetry: boolean;
        }
    ) => Promise<JazzLoadedList | JazzNotLoaded>;
};

type JazzLoadableDirectoryEntrySchema = {
    load: (
        id: string,
        options: {
            loadAs: unknown;
            skipRetry: boolean;
        }
    ) => Promise<JazzDirectoryEntryLike | JazzNotLoaded>;
};

type JazzLoadableTransitionSchema = {
    load: (
        id: string,
        options: {
            loadAs: unknown;
            skipRetry: boolean;
        }
    ) => Promise<JazzRoomTransitionLike | JazzNotLoaded>;
};

type JazzMigratableMessage = {
    sourceMessageId: string;
    kind: "text" | "image";
    text: string;
    senderId: string;
    senderName: string;
    authorAccountId?: string;
    createdAt: number;
    image?: unknown;
    fileName?: string;
    sourceImageId?: string;
};

type JazzDirectorySchemasModule = typeof JazzSchemasModule;

type JazzModuleBundle = {
    co: {
        map: (shape: Record<string, unknown>) => JazzSchema;
        list: (item: unknown) => JazzSchema;
        optional: (value: unknown) => unknown;
        plainText: () => unknown;
        image: () => unknown;
    };
    z: {
        string: () => { optional: () => unknown };
        number: () => unknown;
        enum: (values: string[]) => unknown;
    };
    Group: {
        create: (options?: { owner?: unknown }) => {
            makePublic?: () => void;
            addMember?: (member: unknown, role: "admin" | "manager" | "writer" | "writeOnly" | "reader") => void;
            getRoleOf?: (member: string) => string | undefined;
        };
    };
    CoPlainText: {
        create: (text: string, owner?: unknown) => unknown;
    };
    JazzBrowserContextManager: new () => JazzContextManagerLike;
    createImage: (
        image: Blob | File | string,
        options?: {
            owner?: unknown;
            placeholder?: false | "blur";
            maxSize?: number;
            progressive?: boolean;
        }
    ) => Promise<unknown>;
    loadImageBySize: (
        imageDefinitionOrId: unknown,
        width: number,
        height: number
    ) => Promise<{
        image?: { toBlob: () => Blob | null | undefined };
    } | null>;
};

export type { JazzLoadedItem, JazzLoadedList };

type RoomSubscriptionState = {
    room: JazzLoadedList | undefined;
    callback: (room: JazzLoadedList | undefined) => void;
    unsubscribe: () => void;
};

type WorldRoomOperation = {
    requestKey: string;
    promise: Promise<JazzWorldRoomResolution>;
};

type GlobalJazzState = {
    identity?: string;
    initialization?: Promise<void>;
    ready?: boolean;
    manager?: JazzContextManagerLike;
    transitionLocks?: Map<string, Promise<void>>;
};

export type JazzWorldRoomSource = "directory" | "legacy" | "explicit" | "provisioned";

export type JazzWorldRoomResolution =
    | {
          status: "available";
          roomId: string;
          source: JazzWorldRoomSource;
          permissionModel: JazzRoomPermissionModel;
      }
    | {
          status: "unmapped";
      };

export type JazzWorldRoomErrorCode = "unavailable" | "denied" | "conflict";

export class JazzWorldRoomError extends Error {
    constructor(
        readonly code: JazzWorldRoomErrorCode,
        message: string
    ) {
        super(message);
        this.name = "JazzWorldRoomError";
    }
}

export interface JazzWorldRoomRequest {
    worldKey: string;
    legacyStorageKey: string;
    explicitRoomId?: string;
    roomName?: string;
}

const globalJazzState = globalThis as typeof globalThis & { __WA_JAZZ_STATE?: GlobalJazzState };

export interface JazzRuntimeConfig {
    policy: JazzSyncPolicy;
}

export interface JazzMessagePayload {
    kind: "text" | "image";
    text: string;
    senderId: string;
    senderName: string;
    createdAt: number;
    image?: unknown;
    fileName?: string;
}

export class JazzRuntime {
    private modules: JazzModuleBundle | undefined;
    private directorySchemas: JazzDirectorySchemasModule | undefined;
    private initialized = false;
    private initializedIdentity: string | undefined;
    private initialization: Promise<void> | undefined;
    private initializationIdentity: string | undefined;
    private messageSchema: JazzSchema | undefined;
    private roomSchema: JazzSchema | undefined;
    private account: JazzAccountLike | undefined;
    private roomSubscriptions = new Map<string, RoomSubscriptionState>();
    private destroyed = false;
    private worldRoomResolutionOperations = new Map<string, WorldRoomOperation>();
    private worldRoomProvisionOperations = new Map<string, WorldRoomOperation>();

    async init(config: JazzRuntimeConfig): Promise<void> {
        this.assertNotDestroyed();
        const identity = JSON.stringify(config.policy);
        if (this.initialized) {
            if (this.initializedIdentity !== identity) {
                throw new Error("Jazz runtime is already initialized with an incompatible configuration");
            }
            return;
        }
        if (this.initialization) {
            if (this.initializationIdentity !== identity) {
                throw new Error(
                    "Jazz runtime initialization is already in progress with an incompatible configuration"
                );
            }
            return this.initialization;
        }

        this.initializationIdentity = identity;
        this.initialization = this.initialize(config, identity);
        try {
            await this.initialization;
            this.assertNotDestroyed();
            this.initialized = true;
            this.initializedIdentity = identity;
        } finally {
            this.initialization = undefined;
            if (!this.initialized) {
                this.initializationIdentity = undefined;
            }
        }
    }

    private async initialize(config: JazzRuntimeConfig, identity: string): Promise<void> {
        const [toolsModule, browserModule, mediaModule, directorySchemas] = await Promise.all([
            import("jazz-tools"),
            import("jazz-tools/browser"),
            import("jazz-tools/media"),
            import("./JazzSchemas"),
        ]);

        const missingExports: string[] = [];
        if (!toolsModule.co) missingExports.push("co");
        if (!toolsModule.z) missingExports.push("z");
        if (!toolsModule.Group) missingExports.push("Group");
        if (!toolsModule.CoPlainText) missingExports.push("CoPlainText");
        if (!browserModule.JazzBrowserContextManager) missingExports.push("JazzBrowserContextManager");
        if (!mediaModule.createImage) missingExports.push("createImage");
        if (!mediaModule.loadImageBySize) missingExports.push("loadImageBySize");
        if (missingExports.length > 0) {
            throw new Error(
                `[Jazz Chat] Incompatible jazz-tools package. Missing exports: ${missingExports.join(", ")}.`
            );
        }

        this.modules = {
            co: toolsModule.co as JazzModuleBundle["co"],
            z: toolsModule.z as JazzModuleBundle["z"],
            Group: toolsModule.Group as JazzModuleBundle["Group"],
            CoPlainText: toolsModule.CoPlainText as JazzModuleBundle["CoPlainText"],
            JazzBrowserContextManager:
                browserModule.JazzBrowserContextManager as JazzModuleBundle["JazzBrowserContextManager"],
            createImage: mediaModule.createImage as JazzModuleBundle["createImage"],
            loadImageBySize: mediaModule.loadImageBySize as JazzModuleBundle["loadImageBySize"],
        };
        this.directorySchemas = directorySchemas;

        const state = globalJazzState.__WA_JAZZ_STATE ?? (globalJazzState.__WA_JAZZ_STATE = {});
        if (state.identity && state.identity !== identity) {
            throw new Error("Jazz context is already initialized with an incompatible configuration");
        }
        if (!state.ready) {
            state.identity ??= identity;
            state.initialization ??= (async () => {
                const manager = new this.modules!.JazzBrowserContextManager();
                state.manager = manager;
                await manager.createContext({
                    sync: { ...jazzContextSync(config.policy) },
                    AccountSchema: this.ensureDirectorySchemas().WorkAdventureJazzAccount,
                });
                this.extractAccount(manager);
                state.ready = true;
            })().catch((error) => {
                state.initialization = undefined;
                state.manager = undefined;
                if (!state.ready && state.identity === identity) {
                    state.identity = undefined;
                }
                throw error;
            });
            await state.initialization;
        }

        this.assertNotDestroyed();
        this.account = this.extractAccount(state.manager);
        await this.ensureAccountRoot();
        this.assertNotDestroyed();

        const { messageSchema, roomSchema } = createJazzSchemas(this.modules.co, this.modules.z);
        this.messageSchema = messageSchema;
        this.roomSchema = roomSchema;
    }

    getAccountId(): string {
        this.assertNotDestroyed();
        return this.ensureAccount().$jazz.id;
    }

    canMutateMessage(item: JazzLoadedItem): boolean {
        this.assertNotDestroyed();
        const accountId = this.ensureAccount().$jazz.id;
        if (item.authorAccountId !== accountId) {
            return false;
        }
        const owner = item.$jazz.owner;
        if (!owner || typeof owner !== "object" || !("getRoleOf" in owner)) {
            return false;
        }
        const getRoleOf = (owner as { getRoleOf?: unknown }).getRoleOf;
        if (typeof getRoleOf !== "function") {
            return false;
        }
        const role = getRoleOf.call(owner, accountId);
        return role === "admin" || role === "manager" || role === "writer";
    }

    resolveWorldRoom(request: JazzWorldRoomRequest): Promise<JazzWorldRoomResolution> {
        this.assertNotDestroyed();
        const operationRequest = { ...request };
        const requestKey = this.worldRoomOperationKey(operationRequest);
        const existing = this.worldRoomResolutionOperations.get(operationRequest.worldKey);
        if (existing) {
            if (existing.requestKey !== requestKey) {
                return Promise.reject(
                    new JazzWorldRoomError(
                        "conflict",
                        `Concurrent Jazz room resolution for ${operationRequest.worldKey} used different inputs`
                    )
                );
            }
            return existing.promise;
        }

        const promise = this.resolveWorldRoomInternal(operationRequest).finally(() => {
            if (this.worldRoomResolutionOperations.get(operationRequest.worldKey)?.promise === promise) {
                this.worldRoomResolutionOperations.delete(operationRequest.worldKey);
            }
        });
        this.worldRoomResolutionOperations.set(operationRequest.worldKey, { requestKey, promise });
        return promise;
    }

    provisionWorldRoom(request: JazzWorldRoomRequest): Promise<JazzWorldRoomResolution> {
        this.assertNotDestroyed();
        const operationRequest = { ...request };
        const requestKey = this.worldRoomOperationKey(operationRequest);
        const existing = this.worldRoomProvisionOperations.get(operationRequest.worldKey);
        if (existing) {
            if (existing.requestKey !== requestKey) {
                return Promise.reject(
                    new JazzWorldRoomError(
                        "conflict",
                        `Concurrent Jazz room provisioning for ${operationRequest.worldKey} used different inputs`
                    )
                );
            }
            return existing.promise;
        }

        const promise = (async () => {
            const resolved = await this.resolveWorldRoom(operationRequest);
            this.assertNotDestroyed();
            if (resolved.status === "available") {
                return resolved;
            }

            const room = this.createRoom();
            await this.confirmRoomPersistence(room);
            this.assertNotDestroyed();
            const directoryEntry = await this.persistDirectoryEntry({
                worldKey: operationRequest.worldKey,
                roomId: room.$jazz.id,
                roomName: operationRequest.roomName,
                permissionModel: "account-owned-v1",
            });
            this.assertNotDestroyed();
            const wonProvisioningRace = directoryEntry.roomId === room.$jazz.id;
            if (!wonProvisioningRace) {
                await this.assertRoomAvailable(directoryEntry.roomId);
                this.assertNotDestroyed();
            }
            return {
                status: "available",
                roomId: directoryEntry.roomId,
                source: wonProvisioningRace ? "provisioned" : "directory",
                permissionModel: directoryEntry.permissionModel,
            } satisfies JazzWorldRoomResolution;
        })();

        this.worldRoomProvisionOperations.set(operationRequest.worldKey, { requestKey, promise });
        const clearOperation = () => {
            if (this.worldRoomProvisionOperations.get(operationRequest.worldKey)?.promise === promise) {
                this.worldRoomProvisionOperations.delete(operationRequest.worldKey);
            }
        };
        void promise.then(clearOperation, clearOperation);
        return promise;
    }

    subscribeRoom(roomId: string, callback: (room: JazzLoadedList | undefined) => void): () => void {
        this.assertNotDestroyed();
        const roomSchema = this.ensureRoomSchema();
        const previousState = this.roomSubscriptions.get(roomId);
        const state: RoomSubscriptionState = {
            room: undefined,
            callback,
            unsubscribe: () => undefined,
        };
        this.roomSubscriptions.set(roomId, state);

        try {
            const unsubscribeOrSubscription = roomSchema.subscribe(
                roomId,
                {
                    resolve: {
                        $each: {
                            text: true,
                            image: true,
                        },
                    },
                },
                (value: JazzLoadedList | undefined) => {
                    state.room = value;
                    callback(value);
                }
            );

            state.unsubscribe =
                typeof unsubscribeOrSubscription === "function"
                    ? unsubscribeOrSubscription
                    : unsubscribeOrSubscription.unsubscribe.bind(unsubscribeOrSubscription);
            previousState?.unsubscribe();
        } catch (error) {
            if (this.roomSubscriptions.get(roomId) === state) {
                if (previousState) {
                    this.roomSubscriptions.set(roomId, previousState);
                } else {
                    this.roomSubscriptions.delete(roomId);
                }
            }
            throw error;
        }

        return () => {
            state.unsubscribe();
            if (this.roomSubscriptions.get(roomId) === state) {
                this.roomSubscriptions.delete(roomId);
            }
        };
    }

    async sendText(roomId: string, payload: Omit<JazzMessagePayload, "kind" | "image">): Promise<void> {
        this.assertNotDestroyed();
        const room = this.ensureLoadedRoom(roomId);
        const messageOwner = this.createMessageOwner(room);
        const message = this.createMessage(
            {
                ...payload,
                kind: "text",
            },
            messageOwner
        );
        room.$jazz.push(message);
        this.notifyRoomSubscription(roomId, room);
        return Promise.resolve();
    }

    async sendImage(
        roomId: string,
        file: File,
        payload: Omit<JazzMessagePayload, "kind" | "image" | "fileName">
    ): Promise<void> {
        this.assertNotDestroyed();
        const room = this.ensureLoadedRoom(roomId);
        const modules = this.ensureModules();
        const messageOwner = this.createMessageOwner(room);

        const image = await modules.createImage(file, {
            owner: messageOwner,
        });
        this.assertNotDestroyed();

        const message = this.createMessage(
            {
                ...payload,
                kind: "image",
                text: file.name,
                fileName: file.name,
                image,
            },
            messageOwner
        );
        room.$jazz.push(message);
        this.notifyRoomSubscription(roomId, room);
    }

    editMessage(roomId: string, messageId: string, newText: string): Promise<void> {
        this.assertNotDestroyed();
        const room = this.ensureLoadedRoom(roomId);
        const message = room.find((item) => item?.$jazz?.id === messageId);
        if (!message) {
            return Promise.resolve();
        }
        this.assertMessageMutableByCurrentAccount(message);
        const modules = this.ensureModules();
        message.$jazz.set("text", modules.CoPlainText.create(newText, message.$jazz.owner));
        this.notifyRoomSubscription(roomId, room);
        return Promise.resolve();
    }

    async removeMessage(roomId: string, messageId: string): Promise<void> {
        this.assertNotDestroyed();
        const room = this.ensureLoadedRoom(roomId);
        const index = room.findIndex((item) => item?.$jazz?.id === messageId);
        if (index < 0) {
            return Promise.resolve();
        }
        this.assertMessageMutableByCurrentAccount(room[index]);
        room.$jazz.remove(index);
        this.notifyRoomSubscription(roomId, room);
        return Promise.resolve();
    }

    async resolveImageUrl(imageDefinitionOrId: unknown): Promise<string | undefined> {
        this.assertNotDestroyed();
        if (!imageDefinitionOrId) {
            return undefined;
        }
        const modules = this.ensureModules();
        const loaded = await modules.loadImageBySize(imageDefinitionOrId, 1280, 1280);
        this.assertNotDestroyed();
        const blob = loaded?.image?.toBlob?.();
        if (!blob) {
            return undefined;
        }
        return URL.createObjectURL(blob);
    }

    destroy(): void {
        if (this.destroyed) {
            return;
        }
        this.destroyed = true;
        for (const subscription of this.roomSubscriptions.values()) {
            subscription.unsubscribe();
        }
        this.roomSubscriptions.clear();
        this.worldRoomResolutionOperations.clear();
        this.worldRoomProvisionOperations.clear();
    }

    private async resolveWorldRoomInternal(request: JazzWorldRoomRequest): Promise<JazzWorldRoomResolution> {
        const directoryEntry = await this.readDirectoryEntry(request.worldKey);
        this.assertNotDestroyed();
        if (directoryEntry) {
            if (request.explicitRoomId && request.explicitRoomId !== directoryEntry.roomId) {
                if (directoryEntry.permissionModel === "explicit-existing-v1") {
                    throw new JazzWorldRoomError(
                        "conflict",
                        `Jazz room directory conflict for ${request.worldKey}: ${directoryEntry.roomId} != ${request.explicitRoomId}`
                    );
                }
                return this.transitionDirectoryEntryToExplicit(request, directoryEntry);
            }
            await this.assertRoomAvailable(directoryEntry.roomId);
            this.assertNotDestroyed();
            if (
                request.explicitRoomId &&
                request.explicitRoomId === directoryEntry.roomId &&
                directoryEntry.permissionModel === "explicit-existing-v1"
            ) {
                await this.finalizeResolvedExplicitTransition(request.worldKey, request.explicitRoomId, directoryEntry);
            }
            return {
                status: "available",
                roomId: directoryEntry.roomId,
                source: "directory",
                permissionModel: directoryEntry.permissionModel,
            };
        }

        if (request.explicitRoomId) {
            await this.assertRoomAvailable(request.explicitRoomId);
            this.assertNotDestroyed();
            const entry = await this.persistDirectoryEntry({
                worldKey: request.worldKey,
                roomId: request.explicitRoomId,
                roomName: request.roomName,
                permissionModel: "explicit-existing-v1",
            });
            this.assertNotDestroyed();
            if (entry.roomId !== request.explicitRoomId) {
                throw new JazzWorldRoomError(
                    "conflict",
                    `Jazz room directory conflict for ${request.worldKey}: ${entry.roomId} != ${request.explicitRoomId}`
                );
            }
            return {
                status: "available",
                roomId: request.explicitRoomId,
                source: "explicit",
                permissionModel: "explicit-existing-v1",
            };
        }

        const legacyRoomId = this.getItem(request.legacyStorageKey);
        if (legacyRoomId) {
            await this.assertRoomAvailable(legacyRoomId);
            this.assertNotDestroyed();
            await this.claimLegacyPointer({
                legacyStorageKey: request.legacyStorageKey,
                worldKey: request.worldKey,
                roomId: legacyRoomId,
            });
            this.assertNotDestroyed();
            const entry = await this.persistDirectoryEntry({
                worldKey: request.worldKey,
                roomId: legacyRoomId,
                roomName: request.roomName,
                permissionModel: "legacy-public-v0",
                legacyStorageKey: request.legacyStorageKey,
            });
            this.assertNotDestroyed();
            if (entry.roomId !== legacyRoomId) {
                throw new JazzWorldRoomError(
                    "conflict",
                    `Jazz room directory conflict for ${request.worldKey}: ${entry.roomId} != ${legacyRoomId}`
                );
            }
            return {
                status: "available",
                roomId: legacyRoomId,
                source: "legacy",
                permissionModel: "legacy-public-v0",
            };
        }

        return { status: "unmapped" };
    }

    private transitionDirectoryEntryToExplicit(
        request: JazzWorldRoomRequest,
        observedDirectoryEntry: JazzDirectoryEntryLike
    ): Promise<JazzWorldRoomResolution> {
        const targetRoomId = request.explicitRoomId;
        if (!targetRoomId) {
            return Promise.reject(
                new JazzWorldRoomError("conflict", `Jazz shared-room transition for ${request.worldKey} has no target`)
            );
        }

        return this.withRoomTransitionLock(request.worldKey, async () => {
            this.assertNotDestroyed();
            const directoryEntry = await this.readDirectoryEntry(request.worldKey);
            this.assertNotDestroyed();
            if (!directoryEntry) {
                throw new JazzWorldRoomError(
                    "conflict",
                    `Jazz room directory changed during transition for ${request.worldKey}: source mapping disappeared`
                );
            }

            if (directoryEntry.roomId === targetRoomId) {
                if (directoryEntry.permissionModel !== "explicit-existing-v1") {
                    throw new JazzWorldRoomError(
                        "conflict",
                        `Jazz room directory for ${request.worldKey} already points to ${targetRoomId} without explicit authority`
                    );
                }
                await this.assertRoomAvailable(targetRoomId);
                await this.finalizeResolvedExplicitTransition(request.worldKey, targetRoomId, directoryEntry);
                return {
                    status: "available",
                    roomId: targetRoomId,
                    source: "explicit",
                    permissionModel: "explicit-existing-v1",
                };
            }

            if (
                directoryEntry.roomId !== observedDirectoryEntry.roomId ||
                directoryEntry.permissionModel !== observedDirectoryEntry.permissionModel
            ) {
                throw new JazzWorldRoomError(
                    "conflict",
                    `Jazz room directory changed during transition for ${request.worldKey}: ${directoryEntry.roomId}`
                );
            }
            if (directoryEntry.permissionModel === "explicit-existing-v1") {
                throw new JazzWorldRoomError(
                    "conflict",
                    `Jazz room directory conflict for ${request.worldKey}: ${directoryEntry.roomId} != ${targetRoomId}`
                );
            }

            return this.transitionDirectoryEntryToExplicitLocked(request, directoryEntry, targetRoomId);
        });
    }

    private async transitionDirectoryEntryToExplicitLocked(
        request: JazzWorldRoomRequest,
        directoryEntry: JazzDirectoryEntryLike,
        targetRoomId: string
    ): Promise<JazzWorldRoomResolution> {
        if (directoryEntry.permissionModel === "explicit-existing-v1") {
            throw new JazzWorldRoomError(
                "conflict",
                `Jazz room directory conflict for ${request.worldKey}: explicit authority cannot be used as a migration source`
            );
        }
        const sourcePermissionModel: JazzLocalRoomPermissionModel = directoryEntry.permissionModel;
        const [sourceRoom, targetRoom] = await Promise.all([
            this.loadRoom(directoryEntry.roomId),
            this.loadRoom(targetRoomId),
        ]);
        this.assertNotDestroyed();
        this.assertRoomWritable(targetRoom, targetRoomId);

        const transition = await this.getOrCreateRoomTransition({
            worldKey: request.worldKey,
            sourceRoomId: directoryEntry.roomId,
            targetRoomId,
            sourcePermissionModel,
        });
        this.assertNotDestroyed();

        await this.importRoomHistory(directoryEntry.roomId, sourceRoom, targetRoomId, targetRoom);
        await this.confirmRoomPersistence(targetRoom);
        this.assertNotDestroyed();

        const migratedEntry = await this.persistTransitionDirectoryEntry({
            worldKey: request.worldKey,
            roomId: targetRoomId,
            roomName: request.roomName,
            legacyStorageKey: directoryEntry.legacyStorageKey,
            previousRoomId: directoryEntry.roomId,
            transition,
        });
        this.assertNotDestroyed();
        if (migratedEntry.roomId !== targetRoomId || migratedEntry.permissionModel !== "explicit-existing-v1") {
            throw new JazzWorldRoomError(
                "conflict",
                `Jazz shared-room transition for ${request.worldKey} did not cut over to ${targetRoomId}`
            );
        }

        await this.completeRoomTransition(transition);
        return {
            status: "available",
            roomId: targetRoomId,
            source: "explicit",
            permissionModel: "explicit-existing-v1",
        };
    }

    private withRoomTransitionLock<T>(worldKey: string, operation: () => Promise<T>): Promise<T> {
        const lockName = `wa:jazz:room-transition:v1:${worldKey}`;
        if (typeof navigator !== "undefined" && navigator.locks) {
            return navigator.locks.request(lockName, { mode: "exclusive" }, () => operation());
        }
        return this.withInRealmTransitionLock(lockName, operation);
    }

    private withInRealmTransitionLock<T>(lockName: string, operation: () => Promise<T>): Promise<T> {
        const state = globalJazzState.__WA_JAZZ_STATE ?? (globalJazzState.__WA_JAZZ_STATE = {});
        const locks = state.transitionLocks ?? (state.transitionLocks = new Map<string, Promise<void>>());
        const previous = locks.get(lockName) ?? Promise.resolve();
        const result = previous.catch(() => undefined).then(operation);
        const tail = result.then(
            () => undefined,
            () => undefined
        );
        locks.set(lockName, tail);
        return result.finally(() => {
            if (locks.get(lockName) === tail) {
                locks.delete(lockName);
            }
        });
    }

    private async finalizeResolvedExplicitTransition(
        worldKey: string,
        targetRoomId: string,
        directoryEntry: JazzDirectoryEntryLike
    ): Promise<void> {
        const transition = await this.readRoomTransition(worldKey);
        if (!transition) {
            if (directoryEntry.migrationTransitionId || directoryEntry.previousRoomId) {
                throw new JazzWorldRoomError(
                    "unavailable",
                    `Jazz shared-room transition journal for ${worldKey} is unavailable`
                );
            }
            return;
        }
        if (
            transition.targetRoomId !== targetRoomId ||
            directoryEntry.migrationTransitionId !== transition.$jazz.id ||
            directoryEntry.previousRoomId !== transition.sourceRoomId
        ) {
            throw new JazzWorldRoomError(
                "conflict",
                `Jazz shared-room transition provenance for ${worldKey} does not match directory authority ${targetRoomId}`
            );
        }
        await this.confirmMigratedDirectoryPersistence(worldKey, directoryEntry);
        await this.completeRoomTransition(transition);
    }

    private async getOrCreateRoomTransition(input: {
        worldKey: string;
        sourceRoomId: string;
        targetRoomId: string;
        sourcePermissionModel: JazzLocalRoomPermissionModel;
    }): Promise<JazzRoomTransitionLike> {
        const existing = await this.readRoomTransition(input.worldKey);
        if (existing) {
            this.assertRoomTransitionMatches(existing, input);
            return existing;
        }

        const now = Date.now();
        const transition = await this.ensureDirectorySchemas().JazzRoomTransition.getOrCreateUnique({
            value: {
                schemaVersion: 1,
                worldKeyVersion: 1,
                worldKey: input.worldKey,
                sourceRoomId: input.sourceRoomId,
                targetRoomId: input.targetRoomId,
                sourcePermissionModel: input.sourcePermissionModel,
                state: "copying",
                startedAt: now,
                updatedAt: now,
            },
            unique: `wa:jazz:room-transition:v1:${input.worldKey}`,
            owner: this.ensureAccount() as never,
        });
        this.assertNotDestroyed();
        if (!transition.$isLoaded) {
            const loadingState = transition.$jazz.loadingState;
            if (loadingState === "unauthorized") {
                throw new JazzWorldRoomError("denied", `Jazz room transition for ${input.worldKey} access is denied`);
            }
            throw new JazzWorldRoomError(
                "unavailable",
                `Jazz room transition for ${input.worldKey} is unavailable (${loadingState})`
            );
        }

        const canonical = transition as unknown as JazzRoomTransitionLike;
        this.assertRoomTransitionMatches(canonical, input);
        const transitions = await this.getRoomTransitions();
        transitions.$jazz.set(input.worldKey, canonical);
        await this.confirmJazzValuePersistence(canonical);
        await this.confirmJazzValuePersistence(transitions);
        return canonical;
    }

    private assertRoomTransitionMatches(
        transition: JazzRoomTransitionLike,
        expected: {
            worldKey: string;
            sourceRoomId: string;
            targetRoomId: string;
            sourcePermissionModel: JazzLocalRoomPermissionModel;
        }
    ): void {
        if (
            transition.worldKey !== expected.worldKey ||
            transition.sourceRoomId !== expected.sourceRoomId ||
            transition.targetRoomId !== expected.targetRoomId ||
            transition.sourcePermissionModel !== expected.sourcePermissionModel
        ) {
            throw new JazzWorldRoomError(
                "conflict",
                `Jazz room transition conflict for ${expected.worldKey}: ${transition.sourceRoomId}->${transition.targetRoomId}`
            );
        }
    }

    private async readRoomTransition(worldKey: string): Promise<JazzRoomTransitionLike | undefined> {
        const transitions = await this.getRoomTransitions();
        this.assertNotDestroyed();
        const candidate = transitions[worldKey];
        if (!candidate) {
            return undefined;
        }
        if (this.isRoomTransition(candidate)) {
            return candidate;
        }

        const transitionId = this.getJazzValueId(candidate);
        if (!transitionId) {
            throw new JazzWorldRoomError("conflict", `Invalid Jazz room transition for ${worldKey}`);
        }
        const loaded = await (
            this.ensureDirectorySchemas().JazzRoomTransition as unknown as JazzLoadableTransitionSchema
        ).load(transitionId, {
            loadAs: this.ensureAccount(),
            skipRetry: true,
        });
        this.assertNotDestroyed();
        if (!loaded.$isLoaded && "loadingState" in loaded.$jazz) {
            if (loaded.$jazz.loadingState === "unauthorized") {
                throw new JazzWorldRoomError("denied", `Jazz room transition ${transitionId} access is denied`);
            }
            throw new JazzWorldRoomError(
                "unavailable",
                `Jazz room transition ${transitionId} is unavailable (${loaded.$jazz.loadingState})`
            );
        }
        return loaded as JazzRoomTransitionLike;
    }

    private async importRoomHistory(
        sourceRoomId: string,
        sourceRoom: JazzLoadedList,
        targetRoomId: string,
        targetRoom: JazzLoadedList
    ): Promise<void> {
        const imported = new Map<string, JazzLoadedItem>();
        for (const item of targetRoom) {
            const markerRoom = typeof item.migrationSourceRoomId === "string" ? item.migrationSourceRoomId : undefined;
            const markerMessage =
                typeof item.migrationSourceMessageId === "string" ? item.migrationSourceMessageId : undefined;
            if (!markerRoom || !markerMessage) {
                continue;
            }
            const key = this.migrationMessageKey(markerRoom, markerMessage);
            if (imported.has(key)) {
                throw new JazzWorldRoomError(
                    "conflict",
                    `Jazz target room ${targetRoomId} contains duplicate migration provenance ${markerRoom}/${markerMessage}`
                );
            }
            imported.set(key, item);
        }

        for (const sourceItem of sourceRoom) {
            this.assertNotDestroyed();
            const source = this.normalizeMigratableMessage(sourceItem);
            const key = this.migrationMessageKey(sourceRoomId, source.sourceMessageId);
            const existing = imported.get(key);
            if (existing) {
                if (!this.importedMessageMatches(existing, sourceRoomId, source)) {
                    throw new JazzWorldRoomError(
                        "conflict",
                        `Jazz target room ${targetRoomId} has conflicting migration provenance for ${sourceRoomId}/${source.sourceMessageId}`
                    );
                }
                // eslint-disable-next-line no-await-in-loop -- resumed imports must re-confirm an existing migrated message before skipping it.
                await this.confirmJazzValuePersistence(existing);
                continue;
            }

            // eslint-disable-next-line no-await-in-loop -- preserve source order and make each migrated message durable before advancing.
            const importedMessage = await this.createImportedMessage(sourceRoomId, source, targetRoom);
            this.assertNotDestroyed();
            targetRoom.$jazz.push(importedMessage);
            // eslint-disable-next-line no-await-in-loop -- a retry must be able to observe this exact provenance before the next source message is imported.
            await this.confirmJazzValuePersistence(importedMessage);
            // eslint-disable-next-line no-await-in-loop -- room durability is the resume barrier for each ordered migration step.
            await this.confirmRoomPersistence(targetRoom);
            imported.set(key, importedMessage);
        }
    }

    private normalizeMigratableMessage(item: JazzLoadedItem): JazzMigratableMessage {
        const sourceMessageId = item.$jazz.id;
        if (!sourceMessageId) {
            throw new JazzWorldRoomError("conflict", "Jazz source history contains a message without an id");
        }
        const kind = item.kind === "image" || (!!item.image && item.kind !== "text") ? "image" : "text";
        const senderId = this.toSafeString(item.senderId, "unknown");
        return {
            sourceMessageId,
            kind,
            text: this.readRequiredJazzText(item.text, "unavailable", `source message ${sourceMessageId}`),
            senderId,
            senderName: this.toSafeString(item.senderName, senderId),
            authorAccountId: typeof item.authorAccountId === "string" ? item.authorAccountId : undefined,
            createdAt: typeof item.createdAt === "number" ? item.createdAt : 0,
            image: item.image,
            fileName: typeof item.fileName === "string" ? item.fileName : undefined,
            sourceImageId: this.getJazzValueId(item.image),
        };
    }

    private importedMessageMatches(
        item: JazzLoadedItem,
        sourceRoomId: string,
        source: JazzMigratableMessage
    ): boolean {
        const kind = item.kind === "image" || (!!item.image && item.kind !== "text") ? "image" : "text";
        const authorAccountId = typeof item.authorAccountId === "string" ? item.authorAccountId : undefined;
        const fileName = typeof item.fileName === "string" ? item.fileName : undefined;
        const sourceImageId =
            typeof item.migrationSourceImageId === "string" ? item.migrationSourceImageId : undefined;
        return (
            item.migrationSourceRoomId === sourceRoomId &&
            item.migrationSourceMessageId === source.sourceMessageId &&
            kind === source.kind &&
            this.readRequiredJazzText(
                item.text,
                "conflict",
                `target message ${item.$jazz.id} migration provenance`
            ) === source.text &&
            this.toSafeString(item.senderId, "unknown") === source.senderId &&
            this.toSafeString(item.senderName, source.senderId) === source.senderName &&
            authorAccountId === source.authorAccountId &&
            (typeof item.createdAt === "number" ? item.createdAt : 0) === source.createdAt &&
            fileName === source.fileName &&
            sourceImageId === source.sourceImageId &&
            (source.kind !== "image" || !!item.image)
        );
    }

    private async createImportedMessage(
        sourceRoomId: string,
        source: JazzMigratableMessage,
        targetRoom: JazzLoadedList
    ): Promise<JazzLoadedItem> {
        const messageSchema = this.ensureMessageSchema();
        const modules = this.ensureModules();
        const owner = this.createMessageOwner(targetRoom);
        const image =
            source.kind === "image"
                ? await this.cloneImageForMigration(source.image, owner, source.sourceMessageId)
                : undefined;

        return messageSchema.create(
            {
                kind: source.kind,
                text: modules.CoPlainText.create(source.text, owner),
                senderId: source.senderId,
                senderName: source.senderName,
                authorAccountId: source.authorAccountId,
                createdAt: source.createdAt,
                image,
                fileName: source.fileName,
                migrationSourceRoomId: sourceRoomId,
                migrationSourceMessageId: source.sourceMessageId,
                migrationSourceImageId: source.sourceImageId,
            },
            owner
        ) as JazzLoadedItem;
    }

    private async cloneImageForMigration(
        imageDefinitionOrId: unknown,
        owner: unknown,
        sourceMessageId: string
    ): Promise<unknown> {
        if (!imageDefinitionOrId) {
            throw new JazzWorldRoomError(
                "unavailable",
                `Jazz source image ${sourceMessageId} has no readable image definition`
            );
        }
        const modules = this.ensureModules();
        const loaded = await modules.loadImageBySize(imageDefinitionOrId, 4096, 4096);
        this.assertNotDestroyed();
        const blob = loaded?.image?.toBlob?.();
        if (!blob) {
            throw new JazzWorldRoomError("unavailable", `Jazz source image ${sourceMessageId} cannot be materialized`);
        }
        const image = await modules.createImage(blob, { owner });
        this.assertNotDestroyed();
        await this.confirmJazzValuePersistence(image);
        return image;
    }

    private assertRoomWritable(room: JazzLoadedList, roomId: string): void {
        const accountId = this.ensureAccount().$jazz.id;
        const owner = room.$jazz.owner;
        if (this.getJazzValueId(owner) === accountId) {
            return;
        }
        if (owner && typeof owner === "object" && "getRoleOf" in owner) {
            const getRoleOf = (owner as { getRoleOf?: unknown }).getRoleOf;
            if (typeof getRoleOf === "function") {
                const role = getRoleOf.call(owner, accountId);
                if (role === "admin" || role === "manager" || role === "writer" || role === "writeOnly") {
                    return;
                }
            }
        }
        throw new JazzWorldRoomError("denied", `Jazz room ${roomId} is not writable by the current account`);
    }

    private async persistTransitionDirectoryEntry(input: {
        worldKey: string;
        roomId: string;
        roomName?: string;
        legacyStorageKey?: string;
        previousRoomId: string;
        transition: JazzRoomTransitionLike;
    }): Promise<JazzDirectoryEntryLike> {
        const directory = await this.getRoomDirectory();
        const current = await this.readDirectoryEntry(input.worldKey);
        this.assertNotDestroyed();
        if (current && current.roomId === input.roomId) {
            if (
                current.permissionModel !== "explicit-existing-v1" ||
                current.previousRoomId !== input.previousRoomId ||
                current.migrationTransitionId !== input.transition.$jazz.id
            ) {
                throw new JazzWorldRoomError(
                    "conflict",
                    `Jazz room directory for ${input.worldKey} already points to ${input.roomId} with mismatched transition provenance`
                );
            }
            return this.confirmMigratedDirectoryPersistence(input.worldKey, current);
        }
        if (current && current.roomId !== input.previousRoomId) {
            throw new JazzWorldRoomError(
                "conflict",
                `Jazz room directory changed during transition for ${input.worldKey}: ${current.roomId}`
            );
        }

        const now = Date.now();
        const entry = await this.ensureDirectorySchemas().JazzRoomDirectoryEntry.getOrCreateUnique({
            value: {
                schemaVersion: 1,
                worldKeyVersion: 1,
                worldKey: input.worldKey,
                roomId: input.roomId,
                roomName: input.roomName,
                permissionModel: "explicit-existing-v1",
                createdAt: now,
                updatedAt: now,
                legacyStorageKey: input.legacyStorageKey,
                previousRoomId: input.previousRoomId,
                migrationTransitionId: input.transition.$jazz.id,
                migratedAt: now,
            },
            unique: `wa:jazz:room-directory-transition-entry:v1:${input.worldKey}:${input.roomId}`,
            owner: this.ensureAccount() as never,
        });
        this.assertNotDestroyed();
        if (!entry.$isLoaded) {
            const loadingState = entry.$jazz.loadingState;
            if (loadingState === "unauthorized") {
                throw new JazzWorldRoomError("denied", `Jazz migrated directory entry for ${input.worldKey} is denied`);
            }
            throw new JazzWorldRoomError(
                "unavailable",
                `Jazz migrated directory entry for ${input.worldKey} is unavailable (${loadingState})`
            );
        }
        const canonical = entry as unknown as JazzDirectoryEntryLike;
        if (
            canonical.roomId !== input.roomId ||
            canonical.permissionModel !== "explicit-existing-v1" ||
            canonical.previousRoomId !== input.previousRoomId ||
            canonical.migrationTransitionId !== input.transition.$jazz.id
        ) {
            throw new JazzWorldRoomError("conflict", `Jazz migrated directory entry conflict for ${input.worldKey}`);
        }

        await this.confirmJazzValuePersistence(canonical);
        directory.$jazz.set(input.worldKey, canonical);
        return this.confirmMigratedDirectoryPersistence(input.worldKey, canonical);
    }

    private async confirmMigratedDirectoryPersistence(
        worldKey: string,
        expected: JazzDirectoryEntryLike
    ): Promise<JazzDirectoryEntryLike> {
        await this.confirmJazzValuePersistence(expected);
        const directory = await this.getRoomDirectory();
        await this.confirmJazzValuePersistence(directory);
        this.assertNotDestroyed();

        const readback = await this.readDirectoryEntry(worldKey);
        if (
            !readback ||
            readback.$jazz.id !== expected.$jazz.id ||
            readback.roomId !== expected.roomId ||
            readback.permissionModel !== "explicit-existing-v1" ||
            readback.previousRoomId !== expected.previousRoomId ||
            readback.migrationTransitionId !== expected.migrationTransitionId
        ) {
            throw new JazzWorldRoomError("conflict", `Jazz migrated directory cutover for ${worldKey} did not persist`);
        }
        return readback;
    }

    private async completeRoomTransition(transition: JazzRoomTransitionLike): Promise<void> {
        if (transition.state !== "completed") {
            const now = Date.now();
            transition.$jazz.set("state", "completed");
            transition.$jazz.set("updatedAt", now);
            transition.$jazz.set("completedAt", now);
        }
        await this.confirmJazzValuePersistence(transition);
    }

    private migrationMessageKey(sourceRoomId: string, sourceMessageId: string): string {
        return `${sourceRoomId}\u0000${sourceMessageId}`;
    }

    private readRequiredJazzText(value: unknown, code: JazzWorldRoomErrorCode, context: string): string {
        const text = readJazzTextValue(value);
        if (text !== undefined) {
            return text;
        }
        throw new JazzWorldRoomError(code, `Jazz ${context} text is unavailable or unsupported`);
    }

    private toSafeString(value: unknown, fallback = ""): string {
        if (typeof value === "string") {
            return value;
        }
        if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
            return String(value);
        }
        return fallback;
    }

    private async loadRoom(roomId: string): Promise<JazzLoadedList> {
        const roomSchema = this.ensureRoomSchema() as JazzLoadableRoomSchema;
        let room: JazzLoadedList | JazzNotLoaded;
        try {
            room = await roomSchema.load(roomId, {
                loadAs: this.ensureAccount(),
                resolve: {
                    $each: {
                        text: true,
                        image: true,
                    },
                },
                skipRetry: true,
            });
        } catch (error) {
            throw new JazzWorldRoomError("unavailable", `Jazz room ${roomId} is unavailable: ${String(error)}`);
        }
        this.assertNotDestroyed();

        if (room.$isLoaded || !("loadingState" in room.$jazz)) {
            return room as JazzLoadedList;
        }
        if (room.$jazz.loadingState === "unauthorized") {
            throw new JazzWorldRoomError("denied", `Jazz room ${roomId} access is denied`);
        }
        throw new JazzWorldRoomError(
            "unavailable",
            `Jazz room ${roomId} is unavailable (${room.$jazz.loadingState})`
        );
    }

    private async assertRoomAvailable(roomId: string): Promise<void> {
        await this.loadRoom(roomId);
    }

    private async readDirectoryEntry(worldKey: string): Promise<JazzDirectoryEntryLike | undefined> {
        const directory = await this.getRoomDirectory();
        this.assertNotDestroyed();
        const candidate = directory[worldKey];
        if (!candidate) {
            return undefined;
        }

        if (this.isDirectoryEntry(candidate)) {
            return candidate;
        }

        const entryId = this.getJazzValueId(candidate);
        if (!entryId) {
            throw new Error(`Invalid Jazz room directory entry for ${worldKey}`);
        }
        const loaded = await (
            this.ensureDirectorySchemas().JazzRoomDirectoryEntry as unknown as JazzLoadableDirectoryEntrySchema
        ).load(entryId, {
            loadAs: this.ensureAccount(),
            skipRetry: true,
        });
        this.assertNotDestroyed();
        if (!loaded.$isLoaded && "loadingState" in loaded.$jazz) {
            throw new Error(
                `Jazz room directory entry ${entryId} is unavailable (${loaded.$jazz.loadingState})`
            );
        }
        return loaded as JazzDirectoryEntryLike;
    }

    private async claimLegacyPointer(input: {
        legacyStorageKey: string;
        worldKey: string;
        roomId: string;
    }): Promise<void> {
        this.assertNotDestroyed();
        const claim = await this.ensureDirectorySchemas().JazzLegacyPointerClaim.getOrCreateUnique({
            value: {
                schemaVersion: 1,
                legacyStorageKey: input.legacyStorageKey,
                worldKey: input.worldKey,
                roomId: input.roomId,
                claimedAt: Date.now(),
            },
            unique: `wa:jazz:legacy-pointer-claim:v1:${input.legacyStorageKey}`,
            owner: this.ensureAccount() as never,
        });
        this.assertNotDestroyed();

        if (!claim.$isLoaded) {
            const loadingState = claim.$jazz.loadingState;
            if (loadingState === "unauthorized") {
                throw new JazzWorldRoomError(
                    "denied",
                    `Jazz legacy pointer claim for ${input.legacyStorageKey} access is denied`
                );
            }
            throw new JazzWorldRoomError(
                "unavailable",
                `Jazz legacy pointer claim for ${input.legacyStorageKey} is unavailable (${loadingState})`
            );
        }

        const canonicalClaim = claim as unknown as JazzLegacyPointerClaimLike;
        if (canonicalClaim.worldKey !== input.worldKey || canonicalClaim.roomId !== input.roomId) {
            throw new JazzWorldRoomError(
                "conflict",
                `Legacy Jazz pointer ${input.legacyStorageKey} is already claimed by ${canonicalClaim.worldKey}`
            );
        }

        await this.confirmJazzValuePersistence(canonicalClaim);
        this.assertNotDestroyed();
    }

    private async persistDirectoryEntry(input: {
        worldKey: string;
        roomId: string;
        roomName?: string;
        permissionModel: JazzRoomPermissionModel;
        legacyStorageKey?: string;
    }): Promise<JazzDirectoryEntryLike> {
        this.assertNotDestroyed();
        const existing = await this.readDirectoryEntry(input.worldKey);
        this.assertNotDestroyed();
        if (existing) {
            return existing;
        }

        const now = Date.now();
        const entry = await this.ensureDirectorySchemas().JazzRoomDirectoryEntry.getOrCreateUnique({
            value: {
                schemaVersion: 1,
                worldKeyVersion: 1,
                worldKey: input.worldKey,
                roomId: input.roomId,
                roomName: input.roomName,
                permissionModel: input.permissionModel,
                createdAt: now,
                updatedAt: now,
                legacyStorageKey: input.legacyStorageKey,
            },
            unique: `wa:jazz:room-directory-entry:v1:${input.worldKey}`,
            owner: this.ensureAccount() as never,
        });
        this.assertNotDestroyed();
        if (!entry.$isLoaded) {
            const loadingState = entry.$jazz.loadingState;
            if (loadingState === "unauthorized") {
                throw new JazzWorldRoomError(
                    "denied",
                    `Jazz room directory entry for ${input.worldKey} access is denied`
                );
            }
            throw new JazzWorldRoomError(
                "unavailable",
                `Jazz room directory entry for ${input.worldKey} is unavailable (${loadingState})`
            );
        }

        const canonicalEntry = entry as JazzDirectoryEntryLike;
        const directory = await this.getRoomDirectory();
        this.assertNotDestroyed();
        directory.$jazz.set(input.worldKey, canonicalEntry);
        await this.confirmJazzValuePersistence(canonicalEntry);
        await this.confirmJazzValuePersistence(directory);
        return canonicalEntry;
    }

    private async ensureAccountRoot(): Promise<JazzAccountRootLike> {
        const account = this.ensureAccount();
        const loaded = await account.$jazz.ensureLoaded({
            resolve: {
                root: {
                    roomDirectory: true,
                    roomTransitions: true,
                },
            },
        });
        this.assertNotDestroyed();
        if (!loaded.root?.roomDirectory) {
            throw new Error("Jazz account room directory is unavailable after migration");
        }
        if (!loaded.root.roomTransitions) {
            throw new Error("Jazz account room transitions are unavailable after migration");
        }
        return loaded.root;
    }

    private async getRoomDirectory(): Promise<JazzDirectoryRecordLike> {
        return (await this.ensureAccountRoot()).roomDirectory;
    }

    private async getRoomTransitions(): Promise<JazzDirectoryRecordLike> {
        return (await this.ensureAccountRoot()).roomTransitions;
    }

    private extractAccount(manager: JazzContextManagerLike | undefined): JazzAccountLike {
        const current = manager?.getCurrentValue();
        if (!current || typeof current !== "object" || !("me" in current)) {
            throw new Error("Jazz account identity is unavailable after context initialization");
        }

        const account = (current as { me?: unknown }).me;
        if (!account || typeof account !== "object" || !("$jazz" in account)) {
            throw new Error("Jazz account identity is unavailable after context initialization");
        }

        const jazz = (account as { $jazz?: unknown }).$jazz;
        if (!jazz || typeof jazz !== "object") {
            throw new Error("Jazz account identity is unavailable after context initialization");
        }
        const maybeJazz = jazz as { id?: unknown; ensureLoaded?: unknown };
        if (typeof maybeJazz.id !== "string" || typeof maybeJazz.ensureLoaded !== "function") {
            throw new Error("Jazz account identity is unavailable after context initialization");
        }

        return account as JazzAccountLike;
    }

    private ensureAccount(): JazzAccountLike {
        if (!this.account) {
            throw new Error("Jazz account is not initialized");
        }
        return this.account;
    }

    private isDirectoryEntry(value: unknown): value is JazzDirectoryEntryLike {
        if (!value || typeof value !== "object") {
            return false;
        }
        return typeof (value as { roomId?: unknown }).roomId === "string";
    }

    private isRoomTransition(value: unknown): value is JazzRoomTransitionLike {
        if (!value || typeof value !== "object") {
            return false;
        }
        const candidate = value as {
            worldKey?: unknown;
            sourceRoomId?: unknown;
            targetRoomId?: unknown;
            sourcePermissionModel?: unknown;
            state?: unknown;
        };
        return (
            typeof candidate.worldKey === "string" &&
            typeof candidate.sourceRoomId === "string" &&
            typeof candidate.targetRoomId === "string" &&
            (candidate.sourcePermissionModel === "account-owned-v1" ||
                candidate.sourcePermissionModel === "legacy-public-v0") &&
            (candidate.state === "copying" || candidate.state === "completed")
        );
    }

    private getJazzValueId(value: unknown): string | undefined {
        if (!value || typeof value !== "object" || !("$jazz" in value)) {
            return undefined;
        }
        const jazz = (value as { $jazz?: unknown }).$jazz;
        if (!jazz || typeof jazz !== "object") {
            return undefined;
        }
        const id = (jazz as { id?: unknown }).id;
        return typeof id === "string" ? id : undefined;
    }

    private async confirmJazzValuePersistence(value: unknown): Promise<void> {
        if (!value || typeof value !== "object" || !("$jazz" in value)) {
            throw new Error("Jazz persistence confirmation target is invalid");
        }
        const jazz = (value as { $jazz?: unknown }).$jazz;
        if (!jazz || typeof jazz !== "object") {
            throw new Error("Jazz persistence confirmation target is invalid");
        }
        const waitForSync = (jazz as { waitForSync?: unknown }).waitForSync;
        if (typeof waitForSync !== "function") {
            throw new Error("Jazz persistence confirmation is unavailable");
        }
        await waitForSync.call(jazz);
    }

    private notifyRoomSubscription(roomId: string, room: JazzLoadedList): void {
        const subscription = this.roomSubscriptions.get(roomId);
        if (!subscription || subscription.room !== room || !room.$isLoaded) {
            return;
        }
        subscription.callback(room);
    }

    private async confirmRoomPersistence(room: JazzLoadedList): Promise<void> {
        const waitForSync = room.$jazz.waitForSync;
        if (typeof waitForSync !== "function") {
            throw new Error("Jazz room persistence confirmation is unavailable");
        }
        await waitForSync.call(room.$jazz);
    }

    private createRoom(): JazzLoadedList {
        const roomSchema = this.ensureRoomSchema();
        const modules = this.ensureModules();
        const owner = modules.Group.create({ owner: this.ensureAccount() });
        return roomSchema.create([], owner) as JazzLoadedList;
    }

    private createMessageOwner(room: JazzLoadedList): unknown {
        const modules = this.ensureModules();
        const owner = modules.Group.create({ owner: this.ensureAccount() });
        owner.addMember?.(room.$jazz.owner, "reader");
        return owner;
    }

    private createMessage(payload: JazzMessagePayload, owner: unknown): JazzLoadedItem {
        const messageSchema = this.ensureMessageSchema();
        const modules = this.ensureModules();
        return messageSchema.create(
            {
                kind: payload.kind,
                text: modules.CoPlainText.create(payload.text, owner),
                senderId: payload.senderId,
                senderName: payload.senderName,
                authorAccountId: this.ensureAccount().$jazz.id,
                createdAt: payload.createdAt,
                image: payload.image,
                fileName: payload.fileName,
            },
            owner
        ) as JazzLoadedItem;
    }

    private assertMessageMutableByCurrentAccount(message: JazzLoadedItem): void {
        if (!this.canMutateMessage(message)) {
            throw new Error("Jazz message mutation is not authorized for the current account");
        }
    }

    private ensureLoadedRoom(roomId: string): JazzLoadedList {
        const room = this.roomSubscriptions.get(roomId)?.room;
        if (!room || !room.$isLoaded) {
            throw new Error(`Jazz room ${roomId} is not loaded yet`);
        }
        return room;
    }

    private ensureModules(): JazzModuleBundle {
        if (!this.modules) {
            throw new Error("Jazz runtime is not initialized");
        }
        return this.modules;
    }

    private ensureDirectorySchemas(): JazzDirectorySchemasModule {
        if (!this.directorySchemas) {
            throw new Error("Jazz directory schemas are not initialized");
        }
        return this.directorySchemas;
    }

    private ensureMessageSchema(): JazzSchema {
        if (!this.messageSchema) {
            throw new Error("Jazz message schema is not initialized");
        }
        return this.messageSchema;
    }

    private ensureRoomSchema(): JazzSchema {
        if (!this.roomSchema) {
            throw new Error("Jazz room schema is not initialized");
        }
        return this.roomSchema;
    }

    private assertNotDestroyed(): void {
        if (this.destroyed) {
            throw new Error("Jazz runtime is destroyed");
        }
    }

    private worldRoomOperationKey(request: JazzWorldRoomRequest): string {
        return JSON.stringify([
            request.legacyStorageKey,
            request.explicitRoomId ?? null,
            request.roomName ?? null,
        ]);
    }

    private getItem(key: string): string | null {
        try {
            const storage = globalThis.localStorage;
            if (!storage) throw new Error("localStorage is unavailable");
            return storage.getItem(key);
        } catch (error) {
            throw new Error(`Unable to read Jazz room pointer ${key}: ${String(error)}`, { cause: error });
        }
    }

    private setItem(key: string, value: string): void {
        try {
            if (!globalThis.localStorage) throw new Error("localStorage is unavailable");
            globalThis.localStorage.setItem(key, value);
        } catch (error) {
            throw new Error(`Unable to persist Jazz room pointer ${key}: ${String(error)}`, { cause: error });
        }
    }
}
