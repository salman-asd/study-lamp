import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  adminNav,
  bottomNavItems,
  drawerStudentNav,
  isNavActive,
  settingsNav,
  studentNav,
} from "./navConfig";

describe("isNavActive", () => {
  const cases: Array<[pathname: string, href: string, active: boolean]> = [
    ["/dashboard", "/dashboard", true],
    ["/library", "/dashboard", false],
    ["/playlists", "/playlists", true],
    ["/playlists/playlist-1", "/playlists", true],
    ["/playlists/playlist-1/video-1", "/playlists", true],
    ["/playlists-extra", "/playlists", false],
    ["/study-materials/doc-1", "/study-materials", true],
    ["/notes", "/notes", true],
    ["/notes/page-1", "/notes", true],
    ["/learning", "/learning", true],
    ["/learning/continue", "/learning", true],
    ["/admin", "/admin", true],
    ["/admin/dashboard", "/admin", false],
    ["/admin/users/user-1", "/admin", false],
    ["/admin/dashboard", "/admin/dashboard", true],
    ["/admin/playlists/p-1", "/admin/playlists", true],
    ["/settings", "/settings", true],
    ["/settings/general", "/settings", false],
  ];

  for (const [pathname, href, expected] of cases) {
    it(`${pathname} vs ${href} -> ${expected}`, () => {
      assert.equal(isNavActive(pathname, href), expected);
    });
  }

  it("marks All Users active on its own route and user detail pages", () => {
    const allUsers = adminNav[0].items.find((item) => item.href === "/admin");
    assert.ok(allUsers);
    assert.equal(isNavActive("/admin", allUsers.href, allUsers.aliases), true);
    assert.equal(isNavActive("/admin/users/user-1", allUsers.href, allUsers.aliases), true);
    assert.equal(isNavActive("/admin/dashboard", allUsers.href, allUsers.aliases), false);
  });

  it("honours aliases for grouped settings pages", () => {
    const general = settingsNav.find((item) => item.href === "/settings");
    const google = settingsNav.find((item) => item.href === "/settings/google");
    assert.ok(general && google);
    assert.equal(isNavActive("/settings/general", general.href, general.aliases), true);
    assert.equal(isNavActive("/settings/ai", general.href, general.aliases), true);
    assert.equal(isNavActive("/settings/interests", general.href, general.aliases), false);
    assert.equal(isNavActive("/settings/drive", google.href, google.aliases), true);
  });
});

describe("navigation config", () => {
  it("bottom bar returns exactly six items in bar order", () => {
    assert.equal(bottomNavItems.length, 6);
    assert.deepEqual(bottomNavItems.map((item) => item.href), [
      "/dashboard",
      "/playlists",
      "/library",
      "/study-materials",
      "/notes",
      "/bookmarks",
    ]);
    assert.deepEqual(bottomNavItems.map((item) => item.label), [
      "Home",
      "Playlists",
      "Library",
      "Study Materials",
      "Note",
      "Bookmarks",
    ]);
    assert.deepEqual(bottomNavItems.map((item) => item.shortLabel ?? item.label), [
      "Home",
      "Playlists",
      "Library",
      "Materials",
      "Notes",
      "Bookmarks",
    ]);
    assert.ok(bottomNavItems.every((item) => item.icon));
  });

  it("phone drawer omits the six bar items while the bar is shown", () => {
    const withBar = drawerStudentNav(true);
    const withoutBar = drawerStudentNav(false);

    assert.equal(withBar.length, studentNav.length - 6);
    assert.equal(withoutBar.length, studentNav.length);
    for (const item of bottomNavItems) {
      assert.ok(!withBar.some((entry) => entry.href === item.href), `${item.href} should be omitted`);
      assert.ok(withoutBar.some((entry) => entry.href === item.href), `${item.href} should be listed`);
    }
    assert.ok(!withBar.some((entry) => entry.href === "/bookmarks"));
    assert.ok(!withBar.some((entry) => entry.href === "/library"));
  });

  it("navigation config has no duplicate hrefs", () => {
    const all = [...studentNav, ...settingsNav, ...adminNav.flatMap((group) => group.items)];
    const hrefs = all.map((item) => item.href);
    assert.equal(new Set(hrefs).size, hrefs.length);
  });
});
