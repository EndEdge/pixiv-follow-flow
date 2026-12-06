(() => {
  "use strict";
  const app = (globalThis.PFF ||= {});
  const { t } = globalThis.PFFI18n;
  const types = ["all", "illust", "ugoira", "manga", "novel"];
  const ordinary = ["daily", "weekly", "monthly", "rookie", "male", "female"];
  const modes = {
    all: [...ordinary.slice(0, 4), "original", "daily_ai", "male", "female"],
    illust: ordinary,
    manga: ordinary,
    ugoira: ["daily", "weekly"],
    novel: ordinary,
  };
  function options(content, age) {
    content = types.includes(content) ? content : "all";
    if (age === "r18g") return content === "all" ? ["r18g"] : [];
    if (age === "r18") {
      const result = ["daily_r18", "weekly_r18"];
      if (content !== "ugoira") result.push("male_r18", "female_r18");
      if (content === "all") result.push("daily_r18_ai");
      if (content === "novel") result.push("weekly_r18_ai");
      return result;
    }
    return modes[content];
  }
  function age(mode) {
    return mode === "r18g" ? "r18g" : mode.includes("r18") ? "r18" : "all";
  }
  function validDate(value) {
    if (!/^\d{8}$/.test(value || "")) return "";
    const iso =
      value.slice(0, 4) + "-" + value.slice(4, 6) + "-" + value.slice(6);
    const date = new Date(iso + "T00:00:00Z");
    return Number.isFinite(+date) && date.toISOString().slice(0, 10) === iso
      ? value
      : "";
  }
  function dateOf(value) {
    const parts = String(value || "").match(/\d+/g);
    return (
      validDate(value) ||
      (parts?.length === 3
        ? validDate(
            parts[0] + parts[1].padStart(2, "0") + parts[2].padStart(2, "0"),
          )
        : "")
    );
  }
  function normalizeRoute(route) {
    const content = types.includes(route.content) ? route.content : "all";
    let list = options(content, age(route.mode));
    if (!list.length) list = options(content, "all");
    return {
      ...route,
      content,
      mode: list.includes(route.mode) ? route.mode : list[0],
      date: validDate(route.date),
    };
  }
  async function list(route, page, signal, pinnedDate = "") {
    route = normalizeRoute(route);
    const params = new URLSearchParams({
      mode: route.mode,
      p: String(page),
      lang: app.api.siteLanguage(),
    });
    const requestedDate = validDate(pinnedDate || route.date);
    if (requestedDate) params.set("date", requestedDate);
    if (route.language && route.content === "novel")
      params.set("work_lang", route.language);
    if (route.content !== "novel") {
      params.set("content", route.content);
      params.set("format", "json");
    }
    const raw = await app.api.request(
      (route.content === "novel" ? "/ajax/ranking/novel?" : "/ranking.php?") +
        params,
      { signal },
      true,
    );
    const body = raw.body ?? raw;
    const rows =
      route.content === "novel"
        ? (body.display_a?.rank_a ?? body.contents)
        : body.contents;
    if (!Array.isArray(rows)) throw Error(t("rankingFormatChanged"));
    const date = dateOf(body.date) || requestedDate;
    // Do not combine pages from different ranking snapshots.
    if (requestedDate && date && date !== requestedDate)
      throw Error(t("rankingDateChanged"));
    const rules = rows.length ? await app.api.viewerRules(signal) : undefined;
    const works = rows
      .map((row) => {
        const novel = route.content === "novel";
        const work = app.api.normalize(
          {
            ...row,
            id: row.illust_id ?? row.id,
            userId: row.user_id ?? row.userId,
            userName: row.user_name ?? row.userName,
            profileImageUrl: row.profile_img ?? row.profileImageUrl,
            illustType: row.illust_type ?? row.illustType,
            pageCount: row.illust_page_count ?? row.pageCount,
            width: row.width ?? row.illust_width,
            height: row.height ?? row.illust_height,
            tags: row.tag_a ?? row.tags,
            createDate:
              row.create_date ??
              row.createDate ??
              (row.illust_upload_timestamp
                ? new Date(row.illust_upload_timestamp * 1000).toISOString()
                : ""),
            xRestrict:
              row.x_restrict ??
              row.xRestrict ??
              (age(route.mode) === "r18g"
                ? 2
                : age(route.mode) === "r18"
                  ? 1
                  : 0),
            aiType: row.ai_type ?? row.aiType,
            bookmarkCount: row.bookmark_count ?? row.bookmarkCount,
            isMasked: row.is_masked ?? row.isMasked,
          },
          rules,
        );
        return {
          ...work,
          kind: novel ? "novel" : "work",
          rank: Number(row.rank),
          previousRank: Number(row.yes_rank ?? row.previous_rank),
          summary: String(row.comment || ""),
          characters: Number(row.character_count || 0),
          language: row.language || "",
        };
      })
      .filter(
        (work) =>
          /^\d+$/.test(work.id) &&
          Number.isSafeInteger(work.rank) &&
          work.rank > 0,
      );
    const next = body.next ?? body.display_a?.next;
    const hasNext =
      next != null
        ? next === true || (next !== false && Number(next) > page)
        : body.isLastPage != null
          ? body.isLastPage !== true && rows.length > 0
          : rows.length > 0;
    return {
      works,
      hasNext,
      date,
      previous: dateOf(body.prev_date),
      next: dateOf(body.next_date),
      ids: works.map((w) => w.kind + ":" + w.id),
    };
  }
  app.ranking = {
    types,
    options,
    age,
    normalizeRoute,
    validDate,
    dateOf,
    list,
  };
})();
