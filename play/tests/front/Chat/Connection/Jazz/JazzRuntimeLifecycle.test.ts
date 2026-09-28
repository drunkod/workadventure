import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JazzBrowserContextManager } from "jazz-tools/browser";
import {
    JazzRuntime,
    JazzWorldRoomError,
    type JazzWorldRoomRequest,
    type JazzWorldRoomResolution,
} from "../../../../../src/front/Chat/Connection/Jazz/JazzRuntime";
import { WorkAdventureJazzAccount } from "../../../../../src/front/Chat/Connection/Jazz/JazzSchemas";

const localConfig = { policy: { mode: "local" as const } };
const peerConfig = { policy: { mode: "peer" as const, peer: "ws://localhost:9000" } };
const worldKey = "https://play.workadventure.localhost/_/global/world";
const legacyStorageKey = "wa:jazz:main:https___play_workadventure_localhost___global_world";

type TestStorage = {
    getItem: ReturnType<typeof vi.fn>;
    setItem: ReturnType<typeof vi.fn>;
};

type FakeDirectory = Record<string, unknown> & {
    $jazz: {
        set: ReturnType<typeof vi.fn>;
        waitForSync: ReturnType<typeof vi.fn>;
    };
};

function fakeRoom(id = "room-created") {
    return Object.assign([], {
        $isLoaded: true,
        $jazz: {
            id,
            owner: {},
            push: vi.fn(),
            remove: vi.fn(),
            waitForSync: vi.fn().mockResolvedValue(undefined),
        },
    });
}

function fakeDirectoryEntry(
    roomId: string,
    permissionModel: "account-owned-v1" | "legacy-public-v0" | "explicit-existing-v1" = "account-owned-v1"
) {
    return { roomId, permissionModel };
}

describe("JazzRuntime identity and room-directory lifecycle", () => {
    let originalStorageDescriptor: PropertyDescriptor | undefined;
    let storage: TestStorage;
    let createContext: ReturnType<typeof vi.spyOn>;
    let getCurrentValue: ReturnType<typeof vi.spyOn>;
    let directory: FakeDirectory;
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

        directory = {
            $jazz: {
                set: vi.fn(),
                waitForSync: vi.fn().mockResolvedValue(undefined),
            },
        };
        account = {
            $jazz: {
                id: "co_zstable-account",
                ensureLoaded: vi.fn().mockResolvedValue({
                    root: {
                        roomDirectory: directory,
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

    it("fails with a conflict instead of overwriting a directory entry with a different explicit room", async () => {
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
