import { afterEach, describe, expect, it } from "vitest";
import { CoPlainText, Group, co, z, type InstanceOfSchema } from "jazz-tools";
import {
    createJazzTestAccount,
    disableJazzTestSync,
    setupJazzTestSync,
    TestJazzContextManager,
} from "jazz-tools/testing";
import {
    JazzRuntime,
    type JazzLoadedItem,
    type JazzLoadedList,
} from "../../../../../src/front/Chat/Connection/Jazz/JazzRuntime";
import { createJazzSchemas, mapJazzMessageToChatMessage } from "../../../../../src/front/Chat/Connection/Jazz/schema";
import {
    JazzLegacyPointerClaim,
    JazzRoomDirectoryEntry,
    JazzRoomTransition,
    WorkAdventureJazzAccount,
} from "../../../../../src/front/Chat/Connection/Jazz/JazzSchemas";

function expectPrivateOwner(owner: unknown, accountId: string) {
    if (!owner || typeof owner !== "object" || !("$jazz" in owner)) {
        throw new Error("Expected a Jazz account or group owner");
    }
    if ("getRoleOf" in owner && typeof owner.getRoleOf === "function") {
        expect(owner.getRoleOf("everyone")).toBeUndefined();
        return;
    }
    const jazz = owner.$jazz;
    if (!jazz || typeof jazz !== "object" || !("id" in jazz)) {
        throw new Error("Expected an account-owned Jazz value");
    }
    expect(jazz.id).toBe(accountId);
}

describe("Shared Jazz identity and room directory schema", () => {
    afterEach(() => {
        disableJazzTestSync();
    });

    it("reopens an existing anonymous account under the WorkAdventure schema without changing its Jazz account id", async () => {
        await setupJazzTestSync();
        const existingAccount = await createJazzTestAccount();
        const accountId = existingAccount.$jazz.id;
        const accountSecret = existingAccount.$jazz.localNode.getCurrentAgent().agentSecret;
        await existingAccount.$jazz.waitForAllCoValuesSync();

        const manager = new TestJazzContextManager();
        await manager.createContext(
            {
                AccountSchema: WorkAdventureJazzAccount as never,
            },
            {
                credentials: {
                    accountID: accountId,
                    accountSecret,
                    provider: "anonymous",
                },
            }
        );

        const current = manager.getCurrentValue();
        if (!current || !("me" in current)) {
            throw new Error("Expected an authenticated Jazz account context");
        }

        expect(current.me.$jazz.id).toBe(accountId);
        const migratedAccount = current.me as InstanceOfSchema<typeof WorkAdventureJazzAccount>;
        const migrated = await migratedAccount.$jazz.ensureLoaded({
            resolve: {
                root: {
                    roomDirectory: true,
                    roomTransitions: true,
                },
            },
        });
        expect(migrated.root.roomDirectory).toBeDefined();
        expect(migrated.root.roomTransitions).toBeDefined();
    });

    it("creates a private account root and keeps raw world keys distinct", async () => {
        const account = await createJazzTestAccount({
            AccountSchema: WorkAdventureJazzAccount,
        });
        const loaded = await account.$jazz.ensureLoaded({
            resolve: {
                root: {
                    roomDirectory: true,
                    roomTransitions: true,
                },
            },
        });

        expect(account.$jazz.id).toMatch(/^co_z/);
        expect(loaded.root.roomDirectory).toBeDefined();
        expect(loaded.root.roomTransitions).toBeDefined();
        expectPrivateOwner(loaded.root.$jazz.owner, account.$jazz.id);
        expectPrivateOwner(loaded.root.roomDirectory.$jazz.owner, account.$jazz.id);
        expectPrivateOwner(loaded.root.roomTransitions.$jazz.owner, account.$jazz.id);

        const firstWorld = "https://play.workadventure.localhost/_/global/a:b";
        const secondWorld = "https://play.workadventure.localhost/_/global/a/b";
        const firstEntry = JazzRoomDirectoryEntry.create(
            {
                schemaVersion: 1,
                worldKeyVersion: 1,
                worldKey: firstWorld,
                roomId: "co_zroom-one",
                permissionModel: "account-owned-v1",
                createdAt: 1,
                updatedAt: 1,
            },
            { owner: account }
        );
        const secondEntry = JazzRoomDirectoryEntry.create(
            {
                schemaVersion: 1,
                worldKeyVersion: 1,
                worldKey: secondWorld,
                roomId: "co_zroom-two",
                permissionModel: "account-owned-v1",
                createdAt: 2,
                updatedAt: 2,
            },
            { owner: account }
        );

        loaded.root.roomDirectory.$jazz.set(firstWorld, firstEntry);
        loaded.root.roomDirectory.$jazz.set(secondWorld, secondEntry);

        const reloaded = await account.$jazz.ensureLoaded({
            resolve: {
                root: {
                    roomDirectory: {
                        $each: true,
                    },
                },
            },
        });

        expect(reloaded.$jazz.id).toBe(account.$jazz.id);
        expect(reloaded.root.roomDirectory[firstWorld].roomId).toBe("co_zroom-one");
        expect(reloaded.root.roomDirectory[secondWorld].roomId).toBe("co_zroom-two");
        expect(firstWorld).not.toBe(secondWorld);
    });

    it("preserves and compares real Jazz CoPlainText values instead of treating them as empty", async () => {
        const account = await createJazzTestAccount({
            AccountSchema: WorkAdventureJazzAccount,
        });
        const { messageSchema, roomSchema } = createJazzSchemas(co as never, z as never);
        const sourceText = CoPlainText.create("history must survive", { owner: account });
        const sourceMessage = messageSchema.create(
            {
                kind: "text",
                text: sourceText,
                senderId: "legacy-user",
                senderName: "Legacy User",
                authorAccountId: account.$jazz.id,
                createdAt: 42,
            },
            { owner: account }
        ) as JazzLoadedItem;
        const runtime = new JazzRuntime();
        const normalize = (
            runtime as unknown as {
                normalizeMigratableMessage: (item: JazzLoadedItem) => {
                    sourceMessageId: string;
                    text: string;
                    kind: "text" | "image";
                    senderId: string;
                    senderName: string;
                    authorAccountId?: string;
                    createdAt: number;
                    image?: unknown;
                    fileName?: string;
                    sourceImageId?: string;
                };
            }
        ).normalizeMigratableMessage.bind(runtime);
        const source = normalize(sourceMessage);

        expect(sourceText.toString()).toBe("history must survive");
        expect(source.text).toBe("history must survive");
        expect(
            mapJazzMessageToChatMessage({
                kind: sourceMessage.kind,
                text: sourceMessage.text,
            }).content.body
        ).toBe("history must survive");

        const conflictingText = CoPlainText.create("different history", { owner: account });
        const conflictingTarget = messageSchema.create(
            {
                kind: "text",
                text: conflictingText,
                senderId: "legacy-user",
                senderName: "Legacy User",
                authorAccountId: account.$jazz.id,
                createdAt: 42,
                migrationSourceRoomId: "co_zsource-room",
                migrationSourceMessageId: source.sourceMessageId,
            },
            { owner: account }
        ) as JazzLoadedItem;
        const matches = (
            runtime as unknown as {
                importedMessageMatches: (
                    item: JazzLoadedItem,
                    sourceRoomId: string,
                    source: ReturnType<typeof normalize>
                ) => boolean;
            }
        ).importedMessageMatches(conflictingTarget, "co_zsource-room", source);

        expect(matches).toBe(false);

        const sourceOwner = Group.create({ owner: account });
        const targetOwner = Group.create({ owner: account });
        const sourceRoom = roomSchema.create([sourceMessage], sourceOwner) as JazzLoadedList;
        const targetRoom = roomSchema.create([], targetOwner) as JazzLoadedList;
        Object.assign(
            runtime as unknown as {
                account: typeof account;
                modules: {
                    Group: typeof Group;
                    CoPlainText: typeof CoPlainText;
                };
                messageSchema: typeof messageSchema;
            },
            {
                account,
                modules: {
                    Group,
                    CoPlainText,
                },
                messageSchema,
            }
        );
        const importRoomHistory = (
            runtime as unknown as {
                importRoomHistory: (
                    sourceRoomId: string,
                    sourceRoom: JazzLoadedList,
                    targetRoomId: string,
                    targetRoom: JazzLoadedList
                ) => Promise<void>;
            }
        ).importRoomHistory.bind(runtime);

        await importRoomHistory(sourceRoom.$jazz.id, sourceRoom, targetRoom.$jazz.id, targetRoom);
        await importRoomHistory(sourceRoom.$jazz.id, sourceRoom, targetRoom.$jazz.id, targetRoom);

        expect(targetRoom).toHaveLength(1);
        expect((targetRoom[0].text as CoPlainText).toString()).toBe("history must survive");
        expect(targetRoom[0].migrationSourceRoomId).toBe(sourceRoom.$jazz.id);
        expect(targetRoom[0].migrationSourceMessageId).toBe(sourceMessage.$jazz.id);
        expect(
            mapJazzMessageToChatMessage({
                kind: targetRoom[0].kind,
                text: targetRoom[0].text,
            }).content.body
        ).toBe("history must survive");
    });

    it("records migration provenance without changing the room reference", async () => {
        const account = await createJazzTestAccount({
            AccountSchema: WorkAdventureJazzAccount,
        });
        const legacyStorageKey = "wa:jazz:main:https___play_workadventure_localhost___global_world";
        const worldKey = "https://play.workadventure.localhost/_/global/world";
        const entry = JazzRoomDirectoryEntry.create(
            {
                schemaVersion: 1,
                worldKeyVersion: 1,
                worldKey,
                roomId: "co_zlegacy-room",
                permissionModel: "legacy-public-v0",
                createdAt: 10,
                updatedAt: 10,
                legacyStorageKey,
            },
            { owner: account }
        );

        expect(entry.roomId).toBe("co_zlegacy-room");
        expect(entry.permissionModel).toBe("legacy-public-v0");
        expect(entry.legacyStorageKey).toBe(legacyStorageKey);
    });

    it("binds one lossy legacy storage key to exactly one raw world and room", async () => {
        const account = await createJazzTestAccount({
            AccountSchema: WorkAdventureJazzAccount,
        });
        const legacyStorageKey = "wa:jazz:main:https___play_workadventure_localhost___global_a_b";
        const unique = "wa:jazz:legacy-pointer-claim:v1:" + legacyStorageKey;
        const firstWorld = "https://play.workadventure.localhost/_/global/a:b";
        const secondWorld = "https://play.workadventure.localhost/_/global/a/b";

        const first = await JazzLegacyPointerClaim.getOrCreateUnique({
            value: {
                schemaVersion: 1,
                legacyStorageKey,
                worldKey: firstWorld,
                roomId: "co_zlegacy-one",
                claimedAt: 1,
            },
            unique,
            owner: account,
        });
        const second = await JazzLegacyPointerClaim.getOrCreateUnique({
            value: {
                schemaVersion: 1,
                legacyStorageKey,
                worldKey: secondWorld,
                roomId: "co_zlegacy-two",
                claimedAt: 2,
            },
            unique,
            owner: account,
        });

        expect(first.$isLoaded).toBe(true);
        expect(second.$isLoaded).toBe(true);
        if (!first.$isLoaded || !second.$isLoaded) {
            throw new Error("Expected canonical legacy pointer claim to load");
        }
        expect(first.$jazz.id).toBe(second.$jazz.id);
        expect(second.worldKey).toBe(firstWorld);
        expect(second.roomId).toBe("co_zlegacy-one");
        expectPrivateOwner(first.$jazz.owner, account.$jazz.id);
    });

    it("derives the same unique CoValue id across independent contexts without claiming value consensus", async () => {
        await setupJazzTestSync({ asyncPeers: true });
        const seedAccount = await createJazzTestAccount({ AccountSchema: WorkAdventureJazzAccount });
        const accountId = seedAccount.$jazz.id;
        const accountSecret = seedAccount.$jazz.localNode.getCurrentAgent().agentSecret;
        await seedAccount.$jazz.waitForAllCoValuesSync();

        const openContext = async () => {
            const manager = new TestJazzContextManager();
            await manager.createContext(
                { AccountSchema: WorkAdventureJazzAccount as never },
                {
                    credentials: {
                        accountID: accountId,
                        accountSecret,
                        provider: "anonymous",
                    },
                }
            );
            const current = manager.getCurrentValue();
            if (!current || !("me" in current)) throw new Error("Expected Jazz account context");
            return current.me as InstanceOfSchema<typeof WorkAdventureJazzAccount>;
        };

        const [firstAccount, secondAccount] = await Promise.all([openContext(), openContext()]);
        const worldKey = "https://play.workadventure.localhost/_/global/two-context-world";
        const unique = "wa:jazz:room-directory-entry:v1:" + worldKey;
        const base = {
            schemaVersion: 1 as const,
            worldKeyVersion: 1 as const,
            worldKey,
            permissionModel: "account-owned-v1" as const,
            createdAt: 30,
            updatedAt: 30,
        };
        const [first, second] = await Promise.all([
            JazzRoomDirectoryEntry.getOrCreateUnique({
                value: { ...base, roomId: "co_zcontext-one" },
                unique,
                owner: firstAccount,
            }),
            JazzRoomDirectoryEntry.getOrCreateUnique({
                value: { ...base, roomId: "co_zcontext-two" },
                unique,
                owner: secondAccount,
            }),
        ]);

        expect(first.$jazz.id).toBe(second.$jazz.id);
    });

    it("stores account-private transition and directory cutover provenance", async () => {
        const transitionWorldKey = "https://play.workadventure.localhost/_/global/transition-world";
        const account = await createJazzTestAccount({
            AccountSchema: WorkAdventureJazzAccount,
        });
        const loaded = await account.$jazz.ensureLoaded({
            resolve: {
                root: {
                    roomDirectory: true,
                    roomTransitions: true,
                },
            },
        });
        const transition = JazzRoomTransition.create(
            {
                schemaVersion: 1,
                worldKeyVersion: 1,
                worldKey: transitionWorldKey,
                sourceRoomId: "co_zlocal-room",
                targetRoomId: "co_zshared-room",
                sourcePermissionModel: "account-owned-v1",
                state: "copying",
                startedAt: 40,
                updatedAt: 40,
            },
            { owner: account }
        );
        const entry = JazzRoomDirectoryEntry.create(
            {
                schemaVersion: 1,
                worldKeyVersion: 1,
                worldKey: transitionWorldKey,
                roomId: "co_zshared-room",
                permissionModel: "explicit-existing-v1",
                createdAt: 41,
                updatedAt: 41,
                previousRoomId: "co_zlocal-room",
                migrationTransitionId: transition.$jazz.id,
                migratedAt: 41,
            },
            { owner: account }
        );

        loaded.root.roomTransitions.$jazz.set(transitionWorldKey, transition);
        loaded.root.roomDirectory.$jazz.set(transitionWorldKey, entry);

        const reloaded = await account.$jazz.ensureLoaded({
            resolve: {
                root: {
                    roomTransitions: { $each: true },
                    roomDirectory: { $each: true },
                },
            },
        });

        expect(reloaded.root.roomTransitions[transitionWorldKey].sourceRoomId).toBe("co_zlocal-room");
        expect(reloaded.root.roomTransitions[transitionWorldKey].targetRoomId).toBe("co_zshared-room");
        expect(reloaded.root.roomDirectory[transitionWorldKey].previousRoomId).toBe("co_zlocal-room");
        expect(reloaded.root.roomDirectory[transitionWorldKey].migrationTransitionId).toBe(transition.$jazz.id);
        expectPrivateOwner(transition.$jazz.owner, account.$jazz.id);
    });

    it("converges concurrent first-time directory entry creation on one canonical room reference", async () => {
        const account = await createJazzTestAccount({
            AccountSchema: WorkAdventureJazzAccount,
        });
        const worldKey = "https://play.workadventure.localhost/_/global/concurrent-world";
        const unique = `wa:jazz:room-directory-entry:v1:${worldKey}`;
        const base = {
            schemaVersion: 1 as const,
            worldKeyVersion: 1 as const,
            worldKey,
            permissionModel: "account-owned-v1" as const,
            createdAt: 20,
            updatedAt: 20,
        };

        const [first, second] = await Promise.all([
            JazzRoomDirectoryEntry.getOrCreateUnique({
                value: { ...base, roomId: "co_zcandidate-one" },
                unique,
                owner: account,
            }),
            JazzRoomDirectoryEntry.getOrCreateUnique({
                value: { ...base, roomId: "co_zcandidate-two" },
                unique,
                owner: account,
            }),
        ]);

        expect(first.$isLoaded).toBe(true);
        expect(second.$isLoaded).toBe(true);
        if (!first.$isLoaded || !second.$isLoaded) {
            throw new Error("Expected canonical Jazz room-directory entry to load");
        }
        expect(first.$jazz.id).toBe(second.$jazz.id);
        expect(first.roomId).toBe(second.roomId);
        expect(["co_zcandidate-one", "co_zcandidate-two"]).toContain(first.roomId);
    });
});
