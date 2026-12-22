import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useSession, useWorkbench } from "../app/context.ts";
import settings from "../settings/Settings.module.css";
import { formatSize } from "../transfer/transfer.ts";
import { Group, Row, Small } from "./parts.tsx";

const noSubscription = () => () => {};
const nothing = () => undefined;

/** How many proxies the folder has and how large they are, read again after they went. */
function useProxies(): [
  { readonly count: number; readonly bytes: number } | undefined,
  () => void,
] {
  const { proxies } = useWorkbench();
  const [usage, setUsage] = useState<{ count: number; bytes: number }>();
  const read = useCallback(() => {
    void proxies?.usage().then(setUsage);
  }, [proxies]);
  useEffect(read, [read]);
  return [usage, read];
}

/** Where the open project is: a folder of this computer, or only this browser. */
export function StorageGroup() {
  const workbench = useWorkbench();
  const { projectFolders } = workbench;
  const { t } = useTranslation();
  const { save } = useSession();
  const folders = useSyncExternalStore(
    projectFolders?.subscribe ?? noSubscription,
    projectFolders?.getSnapshot ?? nothing,
  );
  const folder = folders?.open?.record.folder.name;
  return (
    <Group title={t("projectProps.groups.storage")}>
      {folder === undefined ? (
        <Row
          id="storedAs"
          name={t("projectProps.storage.kind.browser")}
          help={t("projectProps.storage.kindHelp.browser")}
        >
          <Small onClick={() => void workbench.exportProject()}>
            {t("saveStatus.browserOnly.saveCopy")}
          </Small>
        </Row>
      ) : (
        <>
          <Row
            id="storedAs"
            name={t("projectProps.storage.kind.folder")}
            help={t("projectProps.storage.kindHelp.folder")}
          />
          <Row
            id="folder"
            name={t("projectProps.storage.folder", { name: folder })}
            help={t("projectProps.storage.folderHelp")}
          >
            <span className={settings.value}>{t(`projectProps.storage.save.${save}`)}</span>
          </Row>
          <ProxiesRow />
        </>
      )}
    </Group>
  );
}

function ProxiesRow() {
  const { proxies, dialogs, notifications } = useWorkbench();
  const { t } = useTranslation();
  const [usage, readUsage] = useProxies();
  const removeProxies = async () => {
    const sure = await dialogs.confirm({
      title: t("projectProps.storage.removeProxiesTitle"),
      message: t("projectProps.storage.removeProxiesMessage"),
      confirm: t("projectProps.storage.removeProxies"),
    });
    if (!sure) return;
    const removed = await proxies?.removeAll();
    if (removed === undefined) notifications.push(t("projectProps.storage.proxiesElsewhere"));
    else notifications.push(t("projectProps.storage.proxiesRemoved", { count: removed }));
    readUsage();
  };
  return (
    <Row
      id="proxies"
      name={t("projectProps.storage.proxies")}
      help={t("projectProps.storage.proxiesHelp")}
    >
      <span className={settings.value} data-testid="project-proxies">
        {usage === undefined
          ? "—"
          : t("projectProps.storage.proxiesValue", {
              count: usage.count,
              size: formatSize(usage.bytes),
            })}
      </span>
      <Small danger disabled={!usage || usage.count === 0} onClick={() => void removeProxies()}>
        {t("projectProps.storage.removeProxies")}
      </Small>
    </Row>
  );
}
