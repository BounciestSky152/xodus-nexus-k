/* SPDX-License-Identifier: MIT
 * Invite mailbox contracts: an accepted invite that Nexus K writes into
 * XODUS_NEXUS_INVITES reaches each registered callback once, on its queue, and
 * nothing else does. Synthetic URIs only; no account, network or game. */
#define COBJMACROS
#define INITGUID
#include <windows.h>
#include <stdio.h>
#include <string.h>
#include "xgameinvite.h"
#include "xtaskqueue.h"
#include "xasyncprovider.h"

static LONG checks, failures;
static IXGameInviteImpl2 *invite;
static IXThreadingImpl *threading;
static WCHAR box[MAX_PATH];
static struct seen *last;
#define CHECK(name, test) do { InterlockedIncrement(&checks); if (!(test)) { InterlockedIncrement(&failures); printf("FAIL %s line=%d\n", name, __LINE__); } } while (0)

static const char *first = "ms-xbl-multiplayer://inviteHandleAccept?handle=00000000-0000-0000-0000-000000000001&invitedXuid=1&senderXuid=2";
static const char *second = "ms-xbl-multiplayer://inviteAccept?invitedUser=1&sender=2&connectionString=probe";
static const char *third = "MS-XBL-MULTIPLAYER://inviteHandleAccept?handle=00000000-0000-0000-0000-000000000003&invitedXuid=1&senderXuid=2";

struct seen
{
    LONG calls;
    char uri[4096];
    DWORD thread;
    HANDLE event;
    XTaskQueueRegistrationToken token;
    BOOL self_unregister;
    BOOLEAN self_result;
};

static void WINAPI on_invite( void *context, const char *uri )
{
    struct seen *seen = context;
    lstrcpynA(seen->uri, uri ? uri : "", sizeof(seen->uri));
    seen->thread = GetCurrentThreadId();
    if (seen->self_unregister)
        seen->self_result = IXGameInviteImpl2_XGameInviteUnregisterForEvent(invite, seen->token, TRUE);
    InterlockedIncrement(&seen->calls);
    SetEvent(seen->event);
}

static void path_of( WCHAR *path, const WCHAR *name )
{
    swprintf(path, MAX_PATH, L"%ls\\%ls", box, name);
}

/* As Nexus K does: write aside, then rename into place. */
static void put( const WCHAR *name, const char *text )
{
    WCHAR path[MAX_PATH], aside[MAX_PATH];
    HANDLE handle;
    DWORD written;
    path_of(path, name);
    swprintf(aside, MAX_PATH, L"%ls.tmp", path);
    handle = CreateFileW(aside, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, 0, NULL);
    CHECK("fixture-open", handle != INVALID_HANDLE_VALUE);
    if (handle == INVALID_HANDLE_VALUE) return;
    CHECK("fixture-write", WriteFile(handle, text, strlen(text), &written, NULL) && written == strlen(text));
    CloseHandle(handle);
    CHECK("fixture-rename", MoveFileW(aside, path));
}

static BOOL present( const WCHAR *name )
{
    WCHAR path[MAX_PATH];
    path_of(path, name);
    return GetFileAttributesW(path) != INVALID_FILE_ATTRIBUTES;
}

static BOOL gone_within( const WCHAR *name, DWORD ms )
{
    DWORD start = GetTickCount();
    while (present(name)) { if (GetTickCount() - start > ms) return FALSE; Sleep(20); }
    return TRUE;
}

static BOOL calls_within( struct seen *seen, LONG calls, DWORD ms )
{
    DWORD start = GetTickCount();
    while (InterlockedCompareExchange(&seen->calls, 0, 0) < calls)
    {
        if (GetTickCount() - start > ms) return FALSE;
        WaitForSingleObject(seen->event, 20);
    }
    return TRUE;
}

static XTaskQueueHandle queue( XTaskQueueDispatchMode mode )
{
    XTaskQueueHandle result = NULL;
    CHECK("queue-create", IXThreadingImpl_XTaskQueueCreate(threading, mode, mode, &result) == S_OK && result);
    return result;
}

static void contracts( void )
{
    XTaskQueueRegistrationToken token = {0}, pending = {0}, unknown = {0x7fffffff};
    struct seen manual = {0}, pool = {0}, self = {0};
    XTaskQueueHandle q_manual = queue(XTaskQueueDispatchMode_Manual), q_pool = queue(XTaskQueueDispatchMode_ThreadPool);
    char tail[3100];
    manual.event = CreateEventW(NULL, FALSE, FALSE, NULL);
    pool.event = CreateEventW(NULL, FALSE, FALSE, NULL);
    self.event = CreateEventW(NULL, FALSE, FALSE, NULL);

    /* Cold launch: the invite that started the title waits for a handler. */
    put(L"early.uri", first);
    Sleep(600);
    CHECK("waits-for-handler", present(L"early.uri"));
    CHECK("null-callback", IXGameInviteImpl2_XGameInviteRegisterForEvent(invite, NULL, NULL, NULL, &token) == E_INVALIDARG);
    CHECK("null-token", IXGameInviteImpl2_XGameInviteRegisterForEvent(invite, NULL, &manual, on_invite, NULL) == E_INVALIDARG);

    CHECK("register-manual", IXGameInviteImpl2_XGameInviteRegisterForEvent(invite, q_manual, &manual, on_invite, &manual.token) == S_OK && manual.token.token);
    CHECK("early-taken", gone_within(L"early.uri", 3000));
    Sleep(100);
    CHECK("manual-not-dispatched", !manual.calls);
    CHECK("manual-dispatch", IXThreadingImpl_XTaskQueueDispatch(threading, q_manual, XTaskQueuePort_Completion, 1000));
    CHECK("manual-once", manual.calls == 1 && !strcmp(manual.uri, first));
    CHECK("manual-on-dispatcher", manual.thread == GetCurrentThreadId());

    /* A running title: every registration receives each invite once. */
    CHECK("register-process-queue", IXGameInviteImpl2_XGameInviteRegisterForEvent(invite, NULL, &pool, on_invite, &pool.token) == S_OK && pool.token.token);
    CHECK("distinct-tokens", pool.token.token != manual.token.token);
    put(L"second.uri", "ms-xbl-multiplayer://inviteAccept?invitedUser=1&sender=2&connectionString=probe\r\n");
    CHECK("pool-delivered", calls_within(&pool, 1, 3000) && !strcmp(pool.uri, second));
    CHECK("manual-second", IXThreadingImpl_XTaskQueueDispatch(threading, q_manual, XTaskQueuePort_Completion, 1000) && manual.calls == 2 && !strcmp(manual.uri, second));

    /* Anything but a printable multiplayer URI is removed, never raised. */
    put(L"bad.uri", "https://example.com/inviteAccept");
    put(L"control.uri", "ms-xbl-multiplayer://inviteAccept?x=\x01");
    memset(tail, 'a', sizeof(tail) - 1); tail[sizeof(tail) - 1] = 0;
    memcpy(tail, "ms-xbl-multiplayer://", 21);
    put(L"long.uri", tail);
    put(L"scheme.uri", "ms-xbl-multiplayer://");
    CHECK("bad-removed", gone_within(L"bad.uri", 3000) && gone_within(L"control.uri", 3000) && gone_within(L"long.uri", 3000) && gone_within(L"scheme.uri", 3000));
    Sleep(600);
    CHECK("bad-not-raised", pool.calls == 1 && !IXThreadingImpl_XTaskQueueDispatch(threading, q_manual, XTaskQueuePort_Completion, 0) && manual.calls == 2);

    /* Without a registration the watcher stops and invites wait again. */
    CHECK("unregister-wait", IXGameInviteImpl2_XGameInviteUnregisterForEvent(invite, pool.token, TRUE));
    CHECK("unregister-nowait", IXGameInviteImpl2_XGameInviteUnregisterForEvent(invite, manual.token, FALSE));
    CHECK("unregister-unknown", IXGameInviteImpl2_XGameInviteUnregisterForEvent(invite, unknown, TRUE));
    put(L"later.uri", third);
    Sleep(1000);
    CHECK("later-waits", present(L"later.uri") && pool.calls == 1);
    CHECK("unregistered-quiet", !IXThreadingImpl_XTaskQueueDispatch(threading, q_manual, XTaskQueuePort_Completion, 0) && manual.calls == 2);

    /* A callback may unregister itself and wait without deadlocking. */
    self.self_unregister = TRUE;
    CHECK("register-again", IXGameInviteImpl2_XGameInviteRegisterForEvent(invite, q_pool, &self, on_invite, &self.token) == S_OK);
    CHECK("later-delivered", calls_within(&self, 1, 3000) && !strcmp(self.uri, third) && self.self_result);
    CHECK("later-taken", gone_within(L"later.uri", 1000));
    put(L"after.uri", first);
    Sleep(1000);
    CHECK("self-unregistered", self.calls == 1 && present(L"after.uri"));

    /* Pending invites are never raised but registration stays usable. */
    CHECK("register-pending", IXGameInviteImpl2_XGameInviteRegisterForPendingEvent(invite, NULL, &pool, on_invite, &pending) == S_OK && pending.token);
    CHECK("unregister-pending", IXGameInviteImpl2_XGameInviteUnregisterForPendingEvent(invite, pending, TRUE));
    CHECK("token-unique", pending.token != self.token.token && pending.token != pool.token.token);

    /* Left registered on purpose: main() unloads the runtime under it. */
    static struct seen kept;
    kept.event = CreateEventW(NULL, FALSE, FALSE, NULL);
    CHECK("register-kept", IXGameInviteImpl2_XGameInviteRegisterForEvent(invite, NULL, &kept, on_invite, &kept.token) == S_OK);
    CHECK("kept-takes-waiting", calls_within(&kept, 1, 3000) && !strcmp(kept.uri, first) && gone_within(L"after.uri", 1000));
    last = &kept;

    IXThreadingImpl_XTaskQueueCloseHandle(threading, q_manual);
    IXThreadingImpl_XTaskQueueCloseHandle(threading, q_pool);
    CloseHandle(manual.event); CloseHandle(pool.event); CloseHandle(self.event);
}

static void cleanup( void )
{
    static const WCHAR *names[] = { L"early.uri", L"second.uri", L"bad.uri", L"control.uri", L"long.uri", L"scheme.uri", L"later.uri", L"after.uri", L"unloaded.uri" };
    WCHAR path[MAX_PATH];
    UINT i;
    for (i = 0; i < sizeof(names) / sizeof(names[0]); i++) { path_of(path, names[i]); DeleteFileW(path); }
    RemoveDirectoryW(box);
}

int main( void )
{
    WCHAR temporary[MAX_PATH], variable[MAX_PATH + 1];
    HRESULT (WINAPI *query)(const GUID *, REFIID, void **);
    HMODULE dll;
    CHECK("temp", GetTempPathW(MAX_PATH, temporary));
    swprintf(box, MAX_PATH, L"%lsnexus-invites-%lu-%lu", temporary, GetCurrentProcessId(), GetTickCount());
    CHECK("mailbox", CreateDirectoryW(box, NULL));
    /* A trailing separator, as a user-supplied path might carry. */
    swprintf(variable, MAX_PATH + 1, L"%ls\\", box);
    CHECK("variable", SetEnvironmentVariableW(L"XODUS_NEXUS_INVITES", variable));
    dll = LoadLibraryW(L"xgameruntime.dll");
    CHECK("load-runtime", dll != NULL);
    if (dll)
    {
        query = (void *)GetProcAddress(dll, "QueryApiImpl");
        CHECK("query-export", query != NULL);
        if (query)
        {
            CHECK("invite-interface", query(&CLSID_XGameInviteImpl, &IID_IXGameInviteImpl2, (void **)&invite) == S_OK && invite);
            CHECK("threading-interface", query(&CLSID_XThreadingImpl, &IID_IXThreadingImpl, (void **)&threading) == S_OK && threading);
            if (invite && threading) contracts();
            if (invite) IXGameInviteImpl2_Release(invite);
            if (threading) IXThreadingImpl_Release(threading);
        }
        /* The watcher holds its own module reference while anything is
         * registered, so the title unloading the runtime cannot pull its code
         * away: a later invite still arrives instead of crashing the process. */
        FreeLibrary(dll);
        if (last)
        {
            put(L"unloaded.uri", second);
            CHECK("unloaded-delivered", calls_within(last, 2, 3000) && !strcmp(last->uri, second));
        }
    }
    cleanup();
    printf("CHECKS %ld FAILURES %ld\n", checks, failures);
    return failures ? 1 : 0;
}
