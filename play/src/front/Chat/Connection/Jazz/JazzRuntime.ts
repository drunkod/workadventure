import { createJazzSchemas, type JazzLoadedItem, type JazzLoadedList, type JazzSchema } from "./schema";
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

type JazzDirectoryEntryLike = JazzRoomDirectoryEntryData & {
    $isLoaded?: boolean;
    $jazz: {
        id: string;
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
                throw new JazzWorldRoomError(
                    "conflict",
                    `Jazz room directory conflict for ${request.worldKey}: ${directoryEntry.roomId} != ${request.explicitRoomId}`
                );
            }
            await this.assertRoomAvailable(directoryEntry.roomId);
            this.assertNotDestroyed();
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

    private async assertRoomAvailable(roomId: string): Promise<void> {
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
            return;
        }
        if (room.$jazz.loadingState === "unauthorized") {
            throw new JazzWorldRoomError("denied", `Jazz room ${roomId} access is denied`);
        }
        throw new JazzWorldRoomError(
            "unavailable",
            `Jazz room ${roomId} is unavailable (${room.$jazz.loadingState})`
        );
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
                },
            },
        });
        this.assertNotDestroyed();
        if (!loaded.root?.roomDirectory) {
            throw new Error("Jazz account room directory is unavailable after migration");
        }
        return loaded.root;
    }

    private async getRoomDirectory(): Promise<JazzDirectoryRecordLike> {
        return (await this.ensureAccountRoot()).roomDirectory;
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
