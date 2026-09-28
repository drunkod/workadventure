import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JazzBrowserContextManager } from "jazz-tools/browser";
import {
    JazzRuntime,
    JazzWorldRoomError,
    type JazzLoadedItem,
    type JazzLoadedList,
    type JazzWorldRoomRequest,
    type JazzWorldRoomResolution,
} from "../../../../../src/front/Chat/Connection/Jazz/JazzRuntime";
import {
    JazzRoomDirectoryEntry,
    WorkAdventureJazzAccount,
} from "../../../../../src/front/Chat/Connection/Jazz/JazzSchemas";

const localConfig = { policy: { mode: "local" as const } };
const peerConfig = { policy: { mode: "peer" as const, peer: "ws://localhost:9000" } };
const worldKey = "https://play.workadventure.localhost/_/global/world";
const legacyStorageKey = "wa:jazz:main:https___play_workadventure_localhost___global_world";

type TestStorage = {
    getItem: ReturnType<typeof vi.fn>;
    setItem: ReturnType<typeof vi.fn>;
};

type FakeRecord = Record<string, unknown> & {
    $jazz: {
        set: ReturnType<typeof vi.fn>;
        waitForSync: ReturnType<typeof vi.fn>;
    };
};

function fakeRecord(): FakeRecord {
    const record = {
        $jazz: {
            set: vi.fn(),
            waitForSync: vi.fn().mockResolvedValue(undefined),
        },
    } as FakeRecord;
    record.$jazz.set.mockImplementation((key: string, value: unknown) => {
        record[key] = value;
    });
    return record;
}

function fakeRoom(id = "room-created", owner: unknown = {}) {
    const room = Object.assign([], {
        $isLoaded: true,
        $jazz: {
            id,
            owner,
            push: vi.fn(),
            remove: vi.fn(),
            waitForSync: vi.fn().mockResolvedValue(undefined),
        },
    });
    room.$jazz.push.mockImplementation((...items: unknown[]) => Array.prototype.push.apply(room, items));
    room.$jazz.remove.mockImplementation((...indexes: number[]) => {
        const sorted = [...indexes].sort((a, b) => b - a);
        const removed: unknown[] = [];
        for (const index of sorted) {
            removed.unshift(...room.splice(index, 1));
        }
        return removed;
    });
    return room;
}

function fakeMessage(id: string, value: Record<string, unknown>): JazzLoadedItem {
    const item = {
        ...value,
        $jazz: {
            id,
            owner: {},
            set(key: string, nextValue: unknown) {
                (item as Record<string, unknown>)[key] = nextValue;
            },
            waitForSync: vi.fn().mockResolvedValue(undefined),
        },
    };
    return item as JazzLoadedItem;
}

function configureMigrationMessageCreation(runtime: JazzRuntime) {
    let nextMessageId = 0;
    let nextGroupId = 0;
    let nextImageId = 0;
    const groupCreate = vi.fn(() => ({
        $jazz: { id: `co_zmessage-owner-${++nextGroupId}` },
        addMember: vi.fn(),
        getRoleOf: (accountId: string) => (accountId === "co_zstable-account" ? "admin" : "reader"),
    }));
    const coPlainTextCreate = vi.fn((text: string) => text);
    const loadImageBySize = vi.fn().mockResolvedValue({
        image: {
            toBlob: () => new Blob(["migrated-image"], { type: "image/png" }),
        },
    });
    const createImage = vi.fn().mockImplementation(() =>
        Promise.resolve({
            $jazz: {
                id: `co_zmigrated-image-${++nextImageId}`,
                waitForSync: vi.fn().mockResolvedValue(undefined),
            },
        })
    );
    const messageCreate = vi.fn((value: unknown, owner?: unknown) => {
        const item = fakeMessage(`co_zmigrated-message-${++nextMessageId}`, value as Record<string, unknown>);
        item.$jazz.owner = owner;
        return item;
    });

    const internals = runtime as unknown as {
        modules: Record<string, unknown>;
        messageSchema: {
            create: typeof messageCreate;
            subscribe: ReturnType<typeof vi.fn>;
        };
    };
    Object.assign(internals.modules, {
        Group: { create: groupCreate },
        CoPlainText: { create: coPlainTextCreate },
        loadImageBySize,
        createImage,
    });
    internals.messageSchema = {
        create: messageCreate,
        subscribe: vi.fn(),
    };
    return { groupCreate, coPlainTextCreate, loadImageBySize, createImage, messageCreate };
}

function fakeDirectoryEntry(
    roomId: string,
    permissionModel: "account-owned-v1" | "legacy-public-v0" | "explicit-existing-v1" = "account-owned-v1"
) {
    return { roomId, permissionModel };
}

type TransitionRuntimeMethods = {
    loadRoom: (roomId: string) => Promise<JazzLoadedList>;
    getOrCreateRoomTransition: (input: Record<string, unknown>) => Promise<unknown>;
    importRoomHistory: (
        sourceRoomId: string,
        sourceRoom: JazzLoadedList,
        targetRoomId: string,
        targetRoom: JazzLoadedList
    ) => Promise<void>;
    confirmRoomPersistence: (room: JazzLoadedList) => Promise<void>;
    persistTransitionDirectoryEntry: (input: Record<string, unknown>) => Promise<unknown>;
    completeRoomTransition: (transition: unknown) => Promise<void>;
};

describe("JazzRuntime identity and room-directory lifecycle", () => {
    let originalStorageDescriptor: PropertyDescriptor | undefined;
    let storage: TestStorage;
    let createContext: ReturnType<typeof vi.spyOn>;
    let getCurrentValue: ReturnType<typeof vi.spyOn>;
    let directory: FakeRecord;
    let transitions: FakeRecord;
    let account: {
        $jazz: {
            id: string;
            ensureLoaded: ReturnType<typeof vi.fn>;
        };
    };

    beforeEach(() => {
        delete (globalThis as typeof globalThis & { __WA_JAZZ_STATE?: unknown }).__WA_JAZZ_STATE;
        originalStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
        storage = {
            getItem: vi.fn().mockReturnValue(null),
            setItem: vi.fn(),
        };
        Object.defineProperty(globalThis, "localStorage", {
            configurable: true,
            value: storage,
        });

        directory = fakeRecord();
        transitions = fakeRecord();
        account = {
            $jazz: {
                id: "co_zstable-account",
                ensureLoaded: vi.fn().mockResolvedValue({
                    root: {
                        roomDirectory: directory,
                        roomTransitions: transitions,
                    },
                }),
            },
        };

        createContext = vi
            .spyOn(JazzBrowserContextManager.prototype, "createContext")
            .mockResolvedValue(undefined as never);
        getCurrentValue = vi
            .spyOn(JazzBrowserContextManager.prototype, "getCurrentValue")
            .mockReturnValue({ me: account } as never);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        delete (globalThis as typeof globalThis & { __WA_JAZZ_STATE?: unknown }).__WA_JAZZ_STATE;
        if (originalStorageDescriptor) {
            Object.defineProperty(globalThis, "localStorage", originalStorageDescriptor);
        } else {
            Reflect.deleteProperty(globalThis, "localStorage");
        }
    });

    it("shares one compatible context initialization and exposes the persisted Jazz account id", async () => {
        let releaseContext!: () => void;
        createContext.mockImplementation(
            () =>
                new Promise<void>((resolve) => {
                    releaseContext = resolve;
                }) as never
        );

        const firstRuntime = new JazzRuntime();
        const secondRuntime = new JazzRuntime();
        const first = firstRuntime.init(localConfig);
        const second = secondRuntime.init(localConfig);

        await vi.waitFor(() => expect(createContext).toHaveBeenCalledTimes(1));
        expect(createContext).toHaveBeenCalledWith({
            sync: { when: "never" },
            AccountSchema: WorkAdventureJazzAccount,
        });

        releaseContext();
        await Promise.all([first, second]);

        expect(firstRuntime.getAccountId()).toBe("co_zstable-account");
        expect(secondRuntime.getAccountId()).toBe("co_zstable-account");
        expect(getCurrentValue).toHaveBeenCalled();

        await firstRuntime.init(localConfig);
        expect(createContext).toHaveBeenCalledTimes(1);
    });

    it("rejects incompatible reinitialization without replacing the active account context", async () => {
        const runtime = new JazzRuntime();
        await runtime.init(localConfig);

        await expect(runtime.init(peerConfig)).rejects.toThrow("incompatible configuration");

        const secondRuntime = new JazzRuntime();
        await expect(secondRuntime.init(peerConfig)).rejects.toThrow("incompatible configuration");
        expect(createContext).toHaveBeenCalledTimes(1);
    });

    it("clears a failed context attempt so an equivalent retry can succeed", async () => {
        createContext.mockRejectedValueOnce(new Error("indexeddb denied")).mockResolvedValueOnce(undefined as never);
        const runtime = new JazzRuntime();

        await expect(runtime.init(localConfig)).rejects.toThrow("indexeddb denied");
        await expect(runtime.init(localConfig)).resolves.toBeUndefined();

        expect(createContext).toHaveBeenCalledTimes(2);
        expect(runtime.getAccountId()).toBe("co_zstable-account");
    });

    it("uses an existing directory entry before explicit ids or legacy pointer storage", async () => {
        directory[worldKey] = {
            roomId: "co_zdirectory-room",
            worldKey,
            schemaVersion: 1,
            worldKeyVersion: 1,
            permissionModel: "account-owned-v1",
            createdAt: 1,
            updatedAt: 1,
            $jazz: { id: "co_zdirectory-entry" },
        };
        const runtime = new JazzRuntime();
        await runtime.init(localConfig);
        const assertRoomAvailable = vi
            .spyOn(
                runtime as unknown as { assertRoomAvailable: (roomId: string) => Promise<void> },
                "assertRoomAvailable"
            )
            .mockResolvedValue(undefined);

        await expect(
            runtime.resolveWorldRoom({
                worldKey,
                legacyStorageKey,
            })
        ).resolves.toEqual({
            status: "available",
            roomId: "co_zdirectory-room",
            source: "directory",
            permissionModel: "account-owned-v1",
        });

        expect(assertRoomAvailable).toHaveBeenCalledWith("co_zdirectory-room");
        expect(storage.getItem).not.toHaveBeenCalled();
    });

    it("finalizes a matching transition journal after directory cutover without re-importing history", async () => {
        const transition = {
            schemaVersion: 1,
            worldKeyVersion: 1,
            worldKey,
            sourceRoomId: "co_zlocal-room",
            targetRoomId: "co_zshared-room",
            sourcePermissionModel: "account-owned-v1",
            state: "copying",
            startedAt: 1,
            updatedAt: 1,
            $jazz: {
                id: "co_ztransition",
                set: vi.fn(),
                waitForSync: vi.fn().mockResolvedValue(undefined),
            },
        };
        directory[worldKey] = {
            roomId: "co_zshared-room",
            worldKey,
            schemaVersion: 1,
            worldKeyVersion: 1,
            permissionModel: "explicit-existing-v1",
            createdAt: 2,
            updatedAt: 2,
            previousRoomId: "co_zlocal-room",
            migrationTransitionId: "co_ztransition",
            migratedAt: 2,
            $jazz: {
                id: "co_zshared-directory-entry",
                waitForSync: vi.fn().mockResolvedValue(undefined),
            },
        };
        transitions[worldKey] = transition;
        const runtime = new JazzRuntime();
        await runtime.init(localConfig);
        const assertRoomAvailable = vi
            .spyOn(
                runtime as unknown as { assertRoomAvailable: (roomId: string) => Promise<void> },
                "assertRoomAvailable"
            )
            .mockResolvedValue(undefined);
        const importHistory = vi.spyOn(runtime as unknown as TransitionRuntimeMethods, "importRoomHistory");

        await expect(
            runtime.resolveWorldRoom({ worldKey, legacyStorageKey, explicitRoomId: "co_zshared-room" })
        ).resolves.toEqual({
            status: "available",
            roomId: "co_zshared-room",
            source: "directory",
            permissionModel: "explicit-existing-v1",
        });
        expect(assertRoomAvailable).toHaveBeenCalledWith("co_zshared-room");
        expect(importHistory).not.toHaveBeenCalled();
        expect(transition.$jazz.set).toHaveBeenCalledWith("state", "completed");
        expect(transition.$jazz.waitForSync).toHaveBeenCalled();
    });

    it("reconfirms directory persistence on same-runtime retry after cutover sync rejection", async () => {
        const localEntry = {
            roomId: "co_zlocal-room",
            worldKey,
            schemaVersion: 1 as const,
            worldKeyVersion: 1 as const,
            permissionModel: "account-owned-v1" as const,
            createdAt: 1,
            updatedAt: 1,
            $jazz: { id: "co_zlocal-entry" },
        };
        directory[worldKey] = localEntry;
        directory.$jazz.waitForSync.mockRejectedValueOnce(new Error("directory sync failed")).mockResolvedValue(undefined);

        const transition = {
            schemaVersion: 1,
            worldKeyVersion: 1,
            worldKey,
            sourceRoomId: "co_zlocal-room",
            targetRoomId: "co_zshared-room",
            sourcePermissionModel: "account-owned-v1",
            state: "copying",
            startedAt: 1,
            updatedAt: 1,
            $jazz: {
                id: "co_ztransition",
                set: vi.fn(),
                waitForSync: vi.fn().mockResolvedValue(undefined),
            },
        };
        transition.$jazz.set.mockImplementation((key: string, value: unknown) => {
            (transition as Record<string, unknown>)[key] = value;
        });
        transitions[worldKey] = transition;

        const migratedEntry = {
            $isLoaded: true,
            schemaVersion: 1,
            worldKeyVersion: 1,
            worldKey,
            roomId: "co_zshared-room",
            permissionModel: "explicit-existing-v1",
            createdAt: 2,
            updatedAt: 2,
            previousRoomId: "co_zlocal-room",
            migrationTransitionId: "co_ztransition",
            migratedAt: 2,
            $jazz: {
                id: "co_zmigrated-entry",
                waitForSync: vi.fn().mockResolvedValue(undefined),
            },
        };
        vi.spyOn(JazzRoomDirectoryEntry, "getOrCreateUnique").mockResolvedValue(migratedEntry as never);

        const runtime = new JazzRuntime();
        await runtime.init(localConfig);
        const transitionRuntime = runtime as unknown as TransitionRuntimeMethods;
        const sourceRoom = fakeRoom("co_zlocal-room") as unknown as JazzLoadedList;
        const targetRoom = fakeRoom("co_zshared-room", {
            getRoleOf: () => "writer",
        }) as unknown as JazzLoadedList;
        vi.spyOn(transitionRuntime, "loadRoom").mockImplementation((roomId: string) =>
            Promise.resolve(roomId === "co_zlocal-room" ? sourceRoom : targetRoom)
        );
        vi.spyOn(transitionRuntime, "importRoomHistory").mockResolvedValue(undefined);

        const request = { worldKey, legacyStorageKey, explicitRoomId: "co_zshared-room" };
        await expect(runtime.resolveWorldRoom(request)).rejects.toThrow("directory sync failed");
        expect(directory[worldKey]).toBe(migratedEntry);
        expect(transition.state).toBe("copying");

        await expect(runtime.resolveWorldRoom(request)).resolves.toEqual({
            status: "available",
            roomId: "co_zshared-room",
            source: "directory",
            permissionModel: "explicit-existing-v1",
        });
        expect(directory.$jazz.waitForSync).toHaveBeenCalledTimes(2);
        expect(migratedEntry.$jazz.waitForSync).toHaveBeenCalledTimes(3);
        expect(transition.$jazz.waitForSync).toHaveBeenCalledTimes(1);
    });

    it("reconfirms an in-memory completed journal on same-runtime retry after transition sync rejection", async () => {
        const transition = {
            schemaVersion: 1,
            worldKeyVersion: 1,
            worldKey,
            sourceRoomId: "co_zlocal-room",
            targetRoomId: "co_zshared-room",
            sourcePermissionModel: "account-owned-v1",
            state: "copying",
            startedAt: 1,
            updatedAt: 1,
            $jazz: {
                id: "co_ztransition",
                set: vi.fn(),
                waitForSync: vi.fn().mockRejectedValueOnce(new Error("transition sync failed")).mockResolvedValue(undefined),
            },
        };
        transition.$jazz.set.mockImplementation((key: string, value: unknown) => {
            (transition as Record<string, unknown>)[key] = value;
        });
        const migratedEntry = {
            roomId: "co_zshared-room",
            worldKey,
            schemaVersion: 1,
            worldKeyVersion: 1,
            permissionModel: "explicit-existing-v1",
            createdAt: 2,
            updatedAt: 2,
            previousRoomId: "co_zlocal-room",
            migrationTransitionId: "co_ztransition",
            migratedAt: 2,
            $jazz: {
                id: "co_zshared-directory-entry",
                waitForSync: vi.fn().mockResolvedValue(undefined),
            },
        };
        directory[worldKey] = migratedEntry;
        transitions[worldKey] = transition;

        const runtime = new JazzRuntime();
        await runtime.init(localConfig);
        vi.spyOn(
            runtime as unknown as { assertRoomAvailable: (roomId: string) => Promise<void> },
            "assertRoomAvailable"
        ).mockResolvedValue(undefined);

        const request = { worldKey, legacyStorageKey, explicitRoomId: "co_zshared-room" };
        await expect(runtime.resolveWorldRoom(request)).rejects.toThrow("transition sync failed");
        expect(transition.state).toBe("completed");

        await expect(runtime.resolveWorldRoom(request)).resolves.toEqual({
            status: "available",
            roomId: "co_zshared-room",
            source: "directory",
            permissionModel: "explicit-existing-v1",
        });
        expect(transition.$jazz.waitForSync).toHaveBeenCalledTimes(2);
        expect(migratedEntry.$jazz.waitForSync).toHaveBeenCalledTimes(2);
        expect(directory.$jazz.waitForSync).toHaveBeenCalledTimes(2);
    });

    it("fails closed instead of importing unsupported collaborative text as empty", async () => {
        const runtime = new JazzRuntime();
        await runtime.init(localConfig);
        const normalize = (
            runtime as unknown as {
                normalizeMigratableMessage: (item: JazzLoadedItem) => unknown;
            }
        ).normalizeMigratableMessage.bind(runtime);

        expect(() =>
            normalize(
                fakeMessage("co_zunsupported-text", {
                    kind: "text",
                    text: { toString: () => "should not be trusted" },
                    senderId: "legacy-user",
                    senderName: "Legacy User",
                    createdAt: 1,
                })
            )
        ).toThrow(
            expect.objectContaining({
                code: "unavailable",
            })
        );
    });

    it("keeps an existing explicit authority fail-closed against a different explicit room", async () => {
        directory[worldKey] = {
            roomId: "co_zdirectory-room",
            worldKey,
            schemaVersion: 1,
            worldKeyVersion: 1,
            permissionModel: "explicit-existing-v1",
            createdAt: 1,
            updatedAt: 1,
            $jazz: { id: "co_zdirectory-entry" },
        };
        const runtime = new JazzRuntime();
        await runtime.init(localConfig);
        const request: JazzWorldRoomRequest = {
            worldKey,
            legacyStorageKey,
            explicitRoomId: "co_zdifferent-room",
        };

        await expect(runtime.resolveWorldRoom(request)).rejects.toMatchObject({
            code: "conflict",
        } satisfies Partial<JazzWorldRoomError>);
        expect(storage.getItem).not.toHaveBeenCalled();
    });

    it("imports local history before cutting over to an explicit shared room", async () => {
        directory[worldKey] = {
            roomId: "co_zlocal-room",
            worldKey,
            schemaVersion: 1,
            worldKeyVersion: 1,
            permissionModel: "account-owned-v1",
            createdAt: 1,
            updatedAt: 1,
            $jazz: { id: "co_zlocal-directory-entry" },
        };
        const runtime = new JazzRuntime();
        await runtime.init(localConfig);
        const transitionRuntime = runtime as unknown as TransitionRuntimeMethods;
        const sourceRoom = fakeRoom("co_zlocal-room") as unknown as JazzLoadedList;
        const targetRoom = fakeRoom("co_zshared-room", {
            getRoleOf: (accountId: string) => (accountId === "co_zstable-account" ? "writer" : "reader"),
        }) as unknown as JazzLoadedList;
        const transition = {
            schemaVersion: 1 as const,
            worldKeyVersion: 1 as const,
            worldKey,
            sourceRoomId: "co_zlocal-room",
            targetRoomId: "co_zshared-room",
            sourcePermissionModel: "account-owned-v1" as const,
            state: "copying" as const,
            startedAt: 1,
            updatedAt: 1,
            $jazz: {
                id: "co_ztransition",
                set: vi.fn(),
                waitForSync: vi.fn().mockResolvedValue(undefined),
            },
        };
        const events: string[] = [];
        vi.spyOn(transitionRuntime, "loadRoom").mockImplementation((roomId: string) =>
            Promise.resolve(roomId === "co_zlocal-room" ? sourceRoom : targetRoom)
        );
        vi.spyOn(transitionRuntime, "getOrCreateRoomTransition").mockResolvedValue(transition);
        vi.spyOn(transitionRuntime, "importRoomHistory").mockImplementation(() => {
            events.push("import");
            return Promise.resolve();
        });
        vi.spyOn(transitionRuntime, "confirmRoomPersistence").mockImplementation(() => {
            events.push("target-sync");
            return Promise.resolve();
        });
        vi.spyOn(transitionRuntime, "persistTransitionDirectoryEntry").mockImplementation(() => {
            events.push("cutover");
            return Promise.resolve({
                roomId: "co_zshared-room",
                permissionModel: "explicit-existing-v1",
            });
        });
        vi.spyOn(transitionRuntime, "completeRoomTransition").mockImplementation(() => {
            events.push("complete");
            return Promise.resolve();
        });

        await expect(
            runtime.resolveWorldRoom({
                worldKey,
                legacyStorageKey,
                explicitRoomId: "co_zshared-room",
                roomName: "Shared",
            })
        ).resolves.toEqual({
            status: "available",
            roomId: "co_zshared-room",
            source: "explicit",
            permissionModel: "explicit-existing-v1",
        });
        expect(events).toEqual(["import", "target-sync", "cutover", "complete"]);
    });

    it("serializes concurrent runtimes so only one imports history before shared cutover", async () => {
        directory[worldKey] = {
            roomId: "co_zlocal-room",
            worldKey,
            schemaVersion: 1,
            worldKeyVersion: 1,
            permissionModel: "account-owned-v1",
            createdAt: 1,
            updatedAt: 1,
            $jazz: { id: "co_zlocal-directory-entry" },
        };
        const transition = {
            schemaVersion: 1,
            worldKeyVersion: 1,
            worldKey,
            sourceRoomId: "co_zlocal-room",
            targetRoomId: "co_zshared-room",
            sourcePermissionModel: "account-owned-v1",
            state: "copying",
            startedAt: 1,
            updatedAt: 1,
            $jazz: {
                id: "co_ztransition",
                set: vi.fn(),
                waitForSync: vi.fn().mockResolvedValue(undefined),
            },
        };
        transitions[worldKey] = transition;
        const migratedEntry = {
            $isLoaded: true,
            schemaVersion: 1,
            worldKeyVersion: 1,
            worldKey,
            roomId: "co_zshared-room",
            permissionModel: "explicit-existing-v1",
            createdAt: 2,
            updatedAt: 2,
            previousRoomId: "co_zlocal-room",
            migrationTransitionId: "co_ztransition",
            migratedAt: 2,
            $jazz: {
                id: "co_zmigrated-entry",
                waitForSync: vi.fn().mockResolvedValue(undefined),
            },
        };
        vi.spyOn(JazzRoomDirectoryEntry, "getOrCreateUnique").mockResolvedValue(migratedEntry as never);

        const firstRuntime = new JazzRuntime();
        const secondRuntime = new JazzRuntime();
        await Promise.all([firstRuntime.init(localConfig), secondRuntime.init(localConfig)]);
        const firstInternals = firstRuntime as unknown as TransitionRuntimeMethods;
        const secondInternals = secondRuntime as unknown as TransitionRuntimeMethods;
        const sourceRoom = fakeRoom("co_zlocal-room") as unknown as JazzLoadedList;
        const targetRoom = fakeRoom("co_zshared-room", {
            getRoleOf: () => "writer",
        }) as unknown as JazzLoadedList;
        vi.spyOn(firstInternals, "loadRoom").mockImplementation((roomId: string) =>
            Promise.resolve(roomId === "co_zlocal-room" ? sourceRoom : targetRoom)
        );
        vi.spyOn(secondInternals, "loadRoom").mockImplementation((roomId: string) =>
            Promise.resolve(roomId === "co_zlocal-room" ? sourceRoom : targetRoom)
        );

        let releaseFirstImport!: () => void;
        const firstImport = vi.spyOn(firstInternals, "importRoomHistory").mockImplementation(
            () =>
                new Promise<void>((resolve) => {
                    releaseFirstImport = resolve;
                })
        );
        const secondImport = vi.spyOn(secondInternals, "importRoomHistory").mockResolvedValue(undefined);
        const request = { worldKey, legacyStorageKey, explicitRoomId: "co_zshared-room" };

        const firstResolution = firstRuntime.resolveWorldRoom(request);
        await vi.waitFor(() => expect(firstImport).toHaveBeenCalledTimes(1));

        const secondResolution = secondRuntime.resolveWorldRoom(request);
        await Promise.resolve();
        await Promise.resolve();
        expect(secondImport).not.toHaveBeenCalled();

        releaseFirstImport();
        await expect(firstResolution).resolves.toMatchObject({
            status: "available",
            roomId: "co_zshared-room",
            permissionModel: "explicit-existing-v1",
        });
        await expect(secondResolution).resolves.toMatchObject({
            status: "available",
            roomId: "co_zshared-room",
            permissionModel: "explicit-existing-v1",
        });
        expect(firstImport).toHaveBeenCalledTimes(1);
        expect(secondImport).not.toHaveBeenCalled();
        expect(directory[worldKey]).toBe(migratedEntry);
    });

    it("keeps the local directory mapping when history import fails before cutover", async () => {
        const localEntry = {
            roomId: "co_zlocal-room",
            worldKey,
            schemaVersion: 1 as const,
            worldKeyVersion: 1 as const,
            permissionModel: "legacy-public-v0" as const,
            createdAt: 1,
            updatedAt: 1,
            $jazz: { id: "co_zlocal-directory-entry" },
        };
        directory[worldKey] = localEntry;
        const runtime = new JazzRuntime();
        await runtime.init(localConfig);
        const transitionRuntime = runtime as unknown as TransitionRuntimeMethods;
        const sourceRoom = fakeRoom("co_zlocal-room") as unknown as JazzLoadedList;
        const targetRoom = fakeRoom("co_zshared-room", {
            getRoleOf: () => "writer",
        }) as unknown as JazzLoadedList;
        vi.spyOn(transitionRuntime, "loadRoom").mockImplementation((roomId: string) =>
            Promise.resolve(roomId === "co_zlocal-room" ? sourceRoom : targetRoom)
        );
        vi.spyOn(transitionRuntime, "getOrCreateRoomTransition").mockResolvedValue({
            worldKey,
            sourceRoomId: "co_zlocal-room",
            targetRoomId: "co_zshared-room",
            sourcePermissionModel: "legacy-public-v0",
            state: "copying",
            $jazz: { id: "co_ztransition" },
        } as never);
        vi.spyOn(transitionRuntime, "importRoomHistory").mockRejectedValue(new Error("copy failed"));
        const cutover = vi.spyOn(transitionRuntime, "persistTransitionDirectoryEntry");

        await expect(
            runtime.resolveWorldRoom({ worldKey, legacyStorageKey, explicitRoomId: "co_zshared-room" })
        ).rejects.toThrow("copy failed");
        expect(cutover).not.toHaveBeenCalled();
        expect(directory[worldKey]).toBe(localEntry);
    });

    it("accepts Jazz writeOnly membership as sufficient target migration authority", async () => {
        const runtime = new JazzRuntime();
        await runtime.init(localConfig);
        const targetRoom = fakeRoom("co_zshared-room", {
            getRoleOf: (accountId: string) => (accountId === "co_zstable-account" ? "writeOnly" : "reader"),
        }) as unknown as JazzLoadedList;
        const assertRoomWritable = (
            runtime as unknown as {
                assertRoomWritable: (room: JazzLoadedList, roomId: string) => void;
            }
        ).assertRoomWritable.bind(runtime);

        expect(() => assertRoomWritable(targetRoom, "co_zshared-room")).not.toThrow();
    });

    it("fails before transition state or cutover when the explicit target is not writable", async () => {
        const localEntry = {
            roomId: "co_zlocal-room",
            worldKey,
            schemaVersion: 1 as const,
            worldKeyVersion: 1 as const,
            permissionModel: "account-owned-v1" as const,
            createdAt: 1,
            updatedAt: 1,
            $jazz: { id: "co_zlocal-directory-entry" },
        };
        directory[worldKey] = localEntry;
        const runtime = new JazzRuntime();
        await runtime.init(localConfig);
        const transitionRuntime = runtime as unknown as TransitionRuntimeMethods;
        const sourceRoom = fakeRoom("co_zlocal-room") as unknown as JazzLoadedList;
        const targetRoom = fakeRoom("co_zshared-room", {
            getRoleOf: () => "reader",
        }) as unknown as JazzLoadedList;
        vi.spyOn(transitionRuntime, "loadRoom").mockImplementation((roomId: string) =>
            Promise.resolve(roomId === "co_zlocal-room" ? sourceRoom : targetRoom)
        );
        const getTransition = vi.spyOn(transitionRuntime, "getOrCreateRoomTransition");
        const cutover = vi.spyOn(transitionRuntime, "persistTransitionDirectoryEntry");

        await expect(
            runtime.resolveWorldRoom({ worldKey, legacyStorageKey, explicitRoomId: "co_zshared-room" })
        ).rejects.toMatchObject({
            code: "denied",
        } satisfies Partial<JazzWorldRoomError>);
        expect(getTransition).not.toHaveBeenCalled();
        expect(cutover).not.toHaveBeenCalled();
        expect(directory[worldKey]).toBe(localEntry);
    });

    it("rejects a different explicit target while a transition for the world is already recorded", async () => {
        const localEntry = {
            roomId: "co_zlocal-room",
            worldKey,
            schemaVersion: 1 as const,
            worldKeyVersion: 1 as const,
            permissionModel: "account-owned-v1" as const,
            createdAt: 1,
            updatedAt: 1,
            $jazz: { id: "co_zlocal-directory-entry" },
        };
        directory[worldKey] = localEntry;
        transitions[worldKey] = {
            schemaVersion: 1,
            worldKeyVersion: 1,
            worldKey,
            sourceRoomId: "co_zlocal-room",
            targetRoomId: "co_zshared-room-a",
            sourcePermissionModel: "account-owned-v1",
            state: "copying",
            startedAt: 1,
            updatedAt: 1,
            $jazz: {
                id: "co_ztransition",
                set: vi.fn(),
                waitForSync: vi.fn().mockResolvedValue(undefined),
            },
        };
        const runtime = new JazzRuntime();
        await runtime.init(localConfig);
        const transitionRuntime = runtime as unknown as TransitionRuntimeMethods;
        const sourceRoom = fakeRoom("co_zlocal-room") as unknown as JazzLoadedList;
        const targetRoom = fakeRoom("co_zshared-room-b", {
            getRoleOf: () => "writer",
        }) as unknown as JazzLoadedList;
        vi.spyOn(transitionRuntime, "loadRoom").mockImplementation((roomId: string) =>
            Promise.resolve(roomId === "co_zlocal-room" ? sourceRoom : targetRoom)
        );
        const cutover = vi.spyOn(transitionRuntime, "persistTransitionDirectoryEntry");

        await expect(
            runtime.resolveWorldRoom({ worldKey, legacyStorageKey, explicitRoomId: "co_zshared-room-b" })
        ).rejects.toMatchObject({
            code: "conflict",
        } satisfies Partial<JazzWorldRoomError>);
        expect(cutover).not.toHaveBeenCalled();
        expect(directory[worldKey]).toBe(localEntry);
    });

    it("imports text and image history once and resumes by exact source provenance", async () => {
        const runtime = new JazzRuntime();
        await runtime.init(localConfig);
        const creation = configureMigrationMessageCreation(runtime);
        const sourceRoom = fakeRoom("co_zlocal-room") as unknown as JazzLoadedList;
        sourceRoom.push(
            fakeMessage("co_zsource-text", {
                kind: "text",
                text: "hello",
                senderId: "legacy-user",
                senderName: "Legacy",
                authorAccountId: "co_zstable-account",
                createdAt: 10,
            }),
            fakeMessage("co_zsource-image", {
                kind: "image",
                text: "photo.png",
                senderId: "legacy-user",
                senderName: "Legacy",
                createdAt: 11,
                image: { $jazz: { id: "co_zsource-image" } },
                fileName: "photo.png",
            })
        );
        const targetRoom = fakeRoom("co_zshared-room", {
            getRoleOf: () => "writer",
        }) as unknown as JazzLoadedList;
        const importHistory = (
            runtime as unknown as {
                importRoomHistory: (
                    sourceRoomId: string,
                    sourceRoom: JazzLoadedList,
                    targetRoomId: string,
                    targetRoom: JazzLoadedList
                ) => Promise<void>;
            }
        ).importRoomHistory.bind(runtime);

        await importHistory("co_zlocal-room", sourceRoom, "co_zshared-room", targetRoom);
        await importHistory("co_zlocal-room", sourceRoom, "co_zshared-room", targetRoom);

        expect(targetRoom).toHaveLength(2);
        expect(targetRoom[0]).toMatchObject({
            kind: "text",
            text: "hello",
            senderId: "legacy-user",
            senderName: "Legacy",
            authorAccountId: "co_zstable-account",
            createdAt: 10,
            migrationSourceRoomId: "co_zlocal-room",
            migrationSourceMessageId: "co_zsource-text",
        });
        expect(targetRoom[1]).toMatchObject({
            kind: "image",
            text: "photo.png",
            fileName: "photo.png",
            migrationSourceRoomId: "co_zlocal-room",
            migrationSourceMessageId: "co_zsource-image",
            migrationSourceImageId: "co_zsource-image",
        });
        expect(creation.messageCreate).toHaveBeenCalledTimes(2);
        expect(creation.loadImageBySize).toHaveBeenCalledTimes(1);
        expect(creation.createImage).toHaveBeenCalledTimes(1);
    });

    it("fails closed when target provenance matches but immutable message content differs", async () => {
        const runtime = new JazzRuntime();
        await runtime.init(localConfig);
        configureMigrationMessageCreation(runtime);
        const sourceRoom = fakeRoom("co_zlocal-room") as unknown as JazzLoadedList;
        sourceRoom.push(
            fakeMessage("co_zsource-text", {
                kind: "text",
                text: "hello",
                senderId: "user-a",
                senderName: "User A",
                createdAt: 10,
            })
        );
        const targetRoom = fakeRoom("co_zshared-room") as unknown as JazzLoadedList;
        targetRoom.push(
            fakeMessage("co_ztarget-existing", {
                kind: "text",
                text: "different",
                senderId: "user-a",
                senderName: "User A",
                createdAt: 10,
                migrationSourceRoomId: "co_zlocal-room",
                migrationSourceMessageId: "co_zsource-text",
            })
        );
        const importHistory = (
            runtime as unknown as {
                importRoomHistory: (
                    sourceRoomId: string,
                    sourceRoom: JazzLoadedList,
                    targetRoomId: string,
                    targetRoom: JazzLoadedList
                ) => Promise<void>;
            }
        ).importRoomHistory.bind(runtime);

        await expect(importHistory("co_zlocal-room", sourceRoom, "co_zshared-room", targetRoom)).rejects.toMatchObject({
            code: "conflict",
        } satisfies Partial<JazzWorldRoomError>);
        expect(targetRoom).toHaveLength(1);
    });

    it("cuts the directory over with previous-room and transition provenance only after persistence", async () => {
        const runtime = new JazzRuntime();
        await runtime.init(localConfig);
        directory[worldKey] = {
            roomId: "co_zlocal-room",
            worldKey,
            schemaVersion: 1,
            worldKeyVersion: 1,
            permissionModel: "account-owned-v1",
            createdAt: 1,
            updatedAt: 1,
            $jazz: { id: "co_zlocal-entry" },
        };
        const transition = {
            $jazz: {
                id: "co_ztransition",
                set: vi.fn(),
                waitForSync: vi.fn().mockResolvedValue(undefined),
            },
        };
        const migratedEntry = {
            $isLoaded: true,
            schemaVersion: 1,
            worldKeyVersion: 1,
            worldKey,
            roomId: "co_zshared-room",
            permissionModel: "explicit-existing-v1",
            createdAt: 20,
            updatedAt: 20,
            previousRoomId: "co_zlocal-room",
            migrationTransitionId: "co_ztransition",
            migratedAt: 20,
            $jazz: {
                id: "co_zmigrated-entry",
                waitForSync: vi.fn().mockResolvedValue(undefined),
            },
        };
        const getOrCreateUnique = vi
            .spyOn(JazzRoomDirectoryEntry, "getOrCreateUnique")
            .mockResolvedValue(migratedEntry as never);
        const persist = (
            runtime as unknown as {
                persistTransitionDirectoryEntry: (input: Record<string, unknown>) => Promise<unknown>;
            }
        ).persistTransitionDirectoryEntry.bind(runtime);

        await expect(
            persist({
                worldKey,
                roomId: "co_zshared-room",
                roomName: "Shared",
                previousRoomId: "co_zlocal-room",
                transition,
            })
        ).resolves.toBe(migratedEntry);

        expect(getOrCreateUnique).toHaveBeenCalledWith(
            expect.objectContaining({
                value: expect.objectContaining({
                    roomId: "co_zshared-room",
                    permissionModel: "explicit-existing-v1",
                    previousRoomId: "co_zlocal-room",
                    migrationTransitionId: "co_ztransition",
                }),
            })
        );
        expect(directory[worldKey]).toBe(migratedEntry);
        expect(migratedEntry.$jazz.waitForSync).toHaveBeenCalled();
        expect(directory.$jazz.waitForSync).toHaveBeenCalled();
    });

    it("adopts the exact legacy room id and records migration provenance without creating a replacement", async () => {
        storage.getItem.mockReturnValue("co_zlegacy-room");
        const runtime = new JazzRuntime();
        await runtime.init(localConfig);
        const assertRoomAvailable = vi
            .spyOn(
                runtime as unknown as { assertRoomAvailable: (roomId: string) => Promise<void> },
                "assertRoomAvailable"
            )
            .mockResolvedValue(undefined);
        const claimLegacyPointer = vi
            .spyOn(
                runtime as unknown as {
                    claimLegacyPointer: (input: Record<string, string>) => Promise<void>;
                },
                "claimLegacyPointer"
            )
            .mockResolvedValue(undefined);
        const persistDirectoryEntry = vi
            .spyOn(
                runtime as unknown as {
                    persistDirectoryEntry: (input: Record<string, unknown>) => Promise<{ roomId: string }>;
                },
                "persistDirectoryEntry"
            )
            .mockResolvedValue(fakeDirectoryEntry("co_zlegacy-room"));
        const createRoom = vi.spyOn(
            runtime as unknown as { createRoom: () => ReturnType<typeof fakeRoom> },
            "createRoom"
        );

        await expect(runtime.resolveWorldRoom({ worldKey, legacyStorageKey, roomName: "Main" })).resolves.toEqual({
            status: "available",
            roomId: "co_zlegacy-room",
            source: "legacy",
            permissionModel: "legacy-public-v0",
        });

        expect(assertRoomAvailable).toHaveBeenCalledWith("co_zlegacy-room");
        expect(claimLegacyPointer).toHaveBeenCalledWith({
            legacyStorageKey,
            worldKey,
            roomId: "co_zlegacy-room",
        });
        expect(persistDirectoryEntry).toHaveBeenCalledWith({
            worldKey,
            roomId: "co_zlegacy-room",
            roomName: "Main",
            permissionModel: "legacy-public-v0",
            legacyStorageKey,
        });
        expect(createRoom).not.toHaveBeenCalled();
        expect(storage.setItem).not.toHaveBeenCalled();
    });

    it("fails closed when a lossy legacy key is already claimed by another raw world", async () => {
        storage.getItem.mockReturnValue("co_zlegacy-room");
        const runtime = new JazzRuntime();
        await runtime.init(localConfig);
        vi.spyOn(
            runtime as unknown as { assertRoomAvailable: (roomId: string) => Promise<void> },
            "assertRoomAvailable"
        ).mockResolvedValue(undefined);
        vi.spyOn(
            runtime as unknown as {
                claimLegacyPointer: (input: Record<string, string>) => Promise<void>;
            },
            "claimLegacyPointer"
        ).mockRejectedValue(
            new JazzWorldRoomError(
                "conflict",
                "legacy storage key is already claimed by another world"
            )
        );
        const persistDirectoryEntry = vi.spyOn(
            runtime as unknown as {
                persistDirectoryEntry: (input: Record<string, unknown>) => Promise<unknown>;
            },
            "persistDirectoryEntry"
        );
        const createRoom = vi.spyOn(
            runtime as unknown as { createRoom: () => ReturnType<typeof fakeRoom> },
            "createRoom"
        );

        await expect(runtime.resolveWorldRoom({ worldKey, legacyStorageKey })).rejects.toMatchObject({
            code: "conflict",
        } satisfies Partial<JazzWorldRoomError>);
        expect(persistDirectoryEntry).not.toHaveBeenCalled();
        expect(createRoom).not.toHaveBeenCalled();
    });

    it("fails closed for a denied known legacy room and never provisions a replacement", async () => {
        storage.getItem.mockReturnValue("co_zdenied-room");
        const runtime = new JazzRuntime();
        await runtime.init(localConfig);
        vi.spyOn(
            runtime as unknown as { assertRoomAvailable: (roomId: string) => Promise<void> },
            "assertRoomAvailable"
        ).mockRejectedValue(new JazzWorldRoomError("denied", "denied"));
        const persistDirectoryEntry = vi.spyOn(
            runtime as unknown as {
                persistDirectoryEntry: (input: Record<string, unknown>) => Promise<void>;
            },
            "persistDirectoryEntry"
        );
        const createRoom = vi.spyOn(
            runtime as unknown as { createRoom: () => ReturnType<typeof fakeRoom> },
            "createRoom"
        );

        await expect(runtime.resolveWorldRoom({ worldKey, legacyStorageKey })).rejects.toMatchObject({
            code: "denied",
        } satisfies Partial<JazzWorldRoomError>);

        expect(persistDirectoryEntry).not.toHaveBeenCalled();
        expect(createRoom).not.toHaveBeenCalled();
    });

    it("returns unmapped without creating anything when directory, explicit id, and legacy pointer are all absent", async () => {
        const runtime = new JazzRuntime();
        await runtime.init(localConfig);
        const createRoom = vi.spyOn(
            runtime as unknown as { createRoom: () => ReturnType<typeof fakeRoom> },
            "createRoom"
        );

        await expect(runtime.resolveWorldRoom({ worldKey, legacyStorageKey })).resolves.toEqual({
            status: "unmapped",
        });
        expect(createRoom).not.toHaveBeenCalled();
    });

    it("rejects mismatched authority inputs while a world resolution is in flight", async () => {
        const runtime = new JazzRuntime();
        await runtime.init(localConfig);
        let release!: (value: JazzWorldRoomResolution) => void;
        const resolveInternal = vi
            .spyOn(
                runtime as unknown as {
                    resolveWorldRoomInternal: (request: JazzWorldRoomRequest) => Promise<JazzWorldRoomResolution>;
                },
                "resolveWorldRoomInternal"
            )
            .mockImplementation(
                () =>
                    new Promise<JazzWorldRoomResolution>((resolve) => {
                        release = resolve;
                    })
            );

        const first = runtime.resolveWorldRoom({ worldKey, legacyStorageKey, roomName: "Main" });
        const conflicting = runtime.resolveWorldRoom({
            worldKey,
            legacyStorageKey,
            roomName: "Main",
            explicitRoomId: "co_zexplicit-room",
        });

        await expect(conflicting).rejects.toMatchObject({ code: "conflict" } satisfies Partial<JazzWorldRoomError>);
        expect(resolveInternal).toHaveBeenCalledTimes(1);
        release({ status: "unmapped" });
        await expect(first).resolves.toEqual({ status: "unmapped" });
    });

    it("rejects mismatched inputs while local provisioning is in flight", async () => {
        const runtime = new JazzRuntime();
        await runtime.init(localConfig);
        let releaseResolution!: (value: JazzWorldRoomResolution) => void;
        vi.spyOn(runtime, "resolveWorldRoom").mockImplementation(
            () =>
                new Promise<JazzWorldRoomResolution>((resolve) => {
                    releaseResolution = resolve;
                })
        );

        const first = runtime.provisionWorldRoom({ worldKey, legacyStorageKey, roomName: "Main" });
        const conflicting = runtime.provisionWorldRoom({ worldKey, legacyStorageKey, roomName: "Other" });

        await expect(conflicting).rejects.toMatchObject({ code: "conflict" } satisfies Partial<JazzWorldRoomError>);
        releaseResolution({
            status: "available",
            roomId: "co_zexisting-room",
            source: "directory",
            permissionModel: "account-owned-v1",
        });
        await expect(first).resolves.toMatchObject({ roomId: "co_zexisting-room" });
    });

    it("single-flights explicit provisioning and persists exactly one new account-owned room", async () => {
        const runtime = new JazzRuntime();
        await runtime.init(localConfig);
        vi.spyOn(runtime, "resolveWorldRoom").mockResolvedValue({ status: "unmapped" });
        const room = fakeRoom();
        const createRoom = vi
            .spyOn(runtime as unknown as { createRoom: () => ReturnType<typeof fakeRoom> }, "createRoom")
            .mockReturnValue(room);
        let releasePersist!: () => void;
        const persistDirectoryEntry = vi
            .spyOn(
                runtime as unknown as {
                    persistDirectoryEntry: (input: Record<string, unknown>) => Promise<{ roomId: string }>;
                },
                "persistDirectoryEntry"
            )
            .mockImplementation(
                () =>
                    new Promise<{ roomId: string }>((resolve) => {
                        releasePersist = () => resolve(fakeDirectoryEntry("room-created"));
                    })
            );

        const first = runtime.provisionWorldRoom({ worldKey, legacyStorageKey, roomName: "Main" });
        const second = runtime.provisionWorldRoom({ worldKey, legacyStorageKey, roomName: "Main" });

        await vi.waitFor(() => expect(persistDirectoryEntry).toHaveBeenCalledTimes(1));
        expect(createRoom).toHaveBeenCalledTimes(1);
        expect(room.$jazz.waitForSync).toHaveBeenCalledTimes(1);

        releasePersist();

        await expect(Promise.all([first, second])).resolves.toEqual([
            {
                status: "available",
                roomId: "room-created",
                source: "provisioned",
                permissionModel: "account-owned-v1",
            },
            {
                status: "available",
                roomId: "room-created",
                source: "provisioned",
                permissionModel: "account-owned-v1",
            },
        ]);
        expect(persistDirectoryEntry).toHaveBeenCalledWith({
            worldKey,
            roomId: "room-created",
            roomName: "Main",
            permissionModel: "account-owned-v1",
        });
    });

    it("returns the canonical directory room when another client wins first-time provisioning", async () => {
        const runtime = new JazzRuntime();
        await runtime.init(localConfig);
        vi.spyOn(runtime, "resolveWorldRoom").mockResolvedValue({ status: "unmapped" });
        const candidateRoom = fakeRoom("co_zloser-room");
        const createRoom = vi
            .spyOn(runtime as unknown as { createRoom: () => ReturnType<typeof fakeRoom> }, "createRoom")
            .mockReturnValue(candidateRoom);
        vi.spyOn(
            runtime as unknown as {
                persistDirectoryEntry: (input: Record<string, unknown>) => Promise<{ roomId: string }>;
            },
            "persistDirectoryEntry"
        ).mockResolvedValue(fakeDirectoryEntry("co_zwinner-room"));
        const assertRoomAvailable = vi
            .spyOn(
                runtime as unknown as { assertRoomAvailable: (roomId: string) => Promise<void> },
                "assertRoomAvailable"
            )
            .mockResolvedValue(undefined);

        await expect(runtime.provisionWorldRoom({ worldKey, legacyStorageKey, roomName: "Main" })).resolves.toEqual({
            status: "available",
            roomId: "co_zwinner-room",
            source: "directory",
            permissionModel: "account-owned-v1",
        });

        expect(createRoom).toHaveBeenCalledTimes(1);
        expect(candidateRoom.$jazz.waitForSync).toHaveBeenCalledTimes(1);
        expect(assertRoomAvailable).toHaveBeenCalledWith("co_zwinner-room");
    });

    it("clears a failed provisioning fence so retry re-resolves before creating another room", async () => {
        const runtime = new JazzRuntime();
        await runtime.init(localConfig);
        const resolveWorldRoom = vi
            .spyOn(runtime, "resolveWorldRoom")
            .mockResolvedValueOnce({ status: "unmapped" })
            .mockResolvedValueOnce({
                status: "available",
                roomId: "co_zrecovered-room",
                source: "directory",
                permissionModel: "account-owned-v1",
            });
        const createRoom = vi
            .spyOn(runtime as unknown as { createRoom: () => ReturnType<typeof fakeRoom> }, "createRoom")
            .mockReturnValue(fakeRoom());
        vi.spyOn(
            runtime as unknown as {
                persistDirectoryEntry: (input: Record<string, unknown>) => Promise<{ roomId: string }>;
            },
            "persistDirectoryEntry"
        ).mockRejectedValueOnce(new Error("directory persistence failed"));

        const first = runtime.provisionWorldRoom({ worldKey, legacyStorageKey, roomName: "Main" });
        await expect(first).rejects.toThrow("directory persistence failed");
        await Promise.resolve();

        const second = runtime.provisionWorldRoom({ worldKey, legacyStorageKey, roomName: "Main" });
        expect(second).not.toBe(first);
        await expect(second).resolves.toEqual({
            status: "available",
            roomId: "co_zrecovered-room",
            source: "directory",
            permissionModel: "account-owned-v1",
        });
        expect(resolveWorldRoom).toHaveBeenCalledTimes(2);
        expect(createRoom).toHaveBeenCalledTimes(1);
    });

    it("creates new rooms with an account-owned group and never makes them public", () => {
        const runtime = new JazzRuntime();
        const group = {
            makePublic: vi.fn(),
            addMember: vi.fn(),
        };
        const groupCreate = vi.fn().mockReturnValue(group);
        const room = fakeRoom();
        const roomCreate = vi.fn().mockReturnValue(room);
        const fakeAccount = account;

        Object.assign(
            runtime as unknown as {
                account: typeof fakeAccount;
                modules: {
                    Group: { create: typeof groupCreate };
                };
                roomSchema: { create: typeof roomCreate };
            },
            {
                account: fakeAccount,
                modules: {
                    Group: { create: groupCreate },
                },
                roomSchema: { create: roomCreate },
            }
        );

        const created = (
            runtime as unknown as {
                createRoom: () => ReturnType<typeof fakeRoom>;
            }
        ).createRoom();

        expect(created).toBe(room);
        expect(groupCreate).toHaveBeenCalledWith({ owner: fakeAccount });
        expect(group.makePublic).not.toHaveBeenCalled();
        expect(group.addMember).not.toHaveBeenCalled();
        expect(roomCreate).toHaveBeenCalledWith([], group);
    });

    it("treats runtime teardown as terminal for new work", async () => {
        const runtime = new JazzRuntime();
        await runtime.init(localConfig);
        runtime.destroy();
        runtime.destroy();

        await expect(runtime.init(localConfig)).rejects.toThrow("Jazz runtime is destroyed");
        expect(() => runtime.getAccountId()).toThrow("Jazz runtime is destroyed");
        expect(() => runtime.resolveWorldRoom({ worldKey, legacyStorageKey })).toThrow("Jazz runtime is destroyed");
        expect(() => runtime.provisionWorldRoom({ worldKey, legacyStorageKey })).toThrow("Jazz runtime is destroyed");
        expect(() => runtime.subscribeRoom("co_zroom", vi.fn())).toThrow("Jazz runtime is destroyed");
        await expect(
            runtime.sendText("co_zroom", {
                text: "late message",
                senderId: "co_zstable-account",
                senderName: "Anonymous",
                createdAt: 1,
            })
        ).rejects.toThrow("Jazz runtime is destroyed");
        await expect(runtime.removeMessage("co_zroom", "message-late")).rejects.toThrow(
            "Jazz runtime is destroyed"
        );
    });

    it("does not resume in-flight provisioning after runtime teardown", async () => {
        const runtime = new JazzRuntime();
        await runtime.init(localConfig);
        let releaseResolution!: () => void;
        vi.spyOn(runtime, "resolveWorldRoom").mockImplementation(
            () =>
                new Promise((resolve) => {
                    releaseResolution = () => resolve({ status: "unmapped" });
                })
        );
        const createRoom = vi.spyOn(
            runtime as unknown as { createRoom: () => ReturnType<typeof fakeRoom> },
            "createRoom"
        );

        const provisioning = runtime.provisionWorldRoom({ worldKey, legacyStorageKey });
        runtime.destroy();
        releaseResolution();

        await expect(provisioning).rejects.toThrow("Jazz runtime is destroyed");
        expect(createRoom).not.toHaveBeenCalled();
    });

    it("fails before provisioning when legacy pointer storage cannot be read", async () => {
        storage.getItem.mockImplementation(() => {
            throw new Error("denied");
        });
        const runtime = new JazzRuntime();
        await runtime.init(localConfig);
        const createRoom = vi.spyOn(
            runtime as unknown as { createRoom: () => ReturnType<typeof fakeRoom> },
            "createRoom"
        );

        await expect(runtime.resolveWorldRoom({ worldKey, legacyStorageKey })).rejects.toThrow(
            "Unable to read Jazz room pointer"
        );
        expect(createRoom).not.toHaveBeenCalled();
    });
});
