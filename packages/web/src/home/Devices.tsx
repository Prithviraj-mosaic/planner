import { type Device, PRODUCT_NAME } from "@planner/schema";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api.ts";
import { Button } from "../ui.tsx";

type DevicesProps = {
  attempt: (work: () => Promise<unknown>) => Promise<boolean>;
};

// auth.DEVICE.1
/** Lists the phones that are signed in, and adds or removes one. */
export function Devices({ attempt }: DevicesProps) {
  const queries = useQueryClient();
  // Only kept here, with the devices that were there before it was made.
  const [link, setLink] = useState<{ address: string; before: string[] }>();
  const joined = (devices: Device[] = []) =>
    devices.some(({ id }) => link && !link.before.includes(id));
  const { data } = useQuery({
    queryKey: ["devices"],
    queryFn: api.devices,
    refetchInterval: ({ state }) =>
      link && !joined(state.data?.devices) ? 2000 : false,
  });
  if (!data) return null;
  const { devices, canAdd, onThisComputer } = data;

  const add = () =>
    attempt(async () => {
      const { address } = await api.addDevice();
      setLink({ address, before: devices.map(({ id }) => id) });
    });

  async function remove(device: Device) {
    const question = device.current
      ? "Sign this device out?"
      : `Remove "${device.name}"? It is signed out at once, and the address for phones changes.`;
    if (!window.confirm(question)) return;
    await attempt(async () => {
      await api.removeDevice(device.id);
      setLink(undefined);
      // Everything, because this device may have signed itself out.
      await queries.invalidateQueries();
    });
  }

  return (
    <section aria-label="Phones" className="space-y-3">
      <h2 className="font-semibold">Phones and other devices</h2>
      {devices.length > 0 && (
        <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
          {devices.map((device) => (
            <li
              key={device.id}
              className="flex items-center gap-3 py-2 pr-3 pl-4 max-md:flex-wrap"
            >
              <span className="mr-auto font-medium">
                {device.name}
                {device.current && " (this device)"}
              </span>
              <span className="text-sm text-muted">
                Last used {new Date(device.lastUsedAt).toLocaleString()}
              </span>
              <Button
                aria-label={`Remove ${device.name}`}
                onClick={() => remove(device)}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      {link && joined(devices) && (
        <p role="status" className="text-sm">
          The new device is signed in. You can bookmark any plan on it.
        </p>
      )}
      {link && !joined(devices) && (
        <div className="space-y-3 rounded-lg border border-line bg-surface p-4 text-sm">
          <p>
            On your phone, in the same network, type this address. Anyone who
            has it can sign in, until you stop {PRODUCT_NAME} or remove a
            device.
          </p>
          <pre className="overflow-x-auto rounded-md border border-line p-2 text-base">
            {link.address}
          </pre>
          <Button onClick={() => setLink(undefined)}>Close</Button>
        </div>
      )}
      {canAdd && (!link || joined(devices)) && (
        <Button onClick={add}>Add a phone</Button>
      )}
      {!canAdd && (
        <p className="text-sm text-muted">
          {onThisComputer ? (
            <>
              To review plans on a phone, stop {PRODUCT_NAME} and start it with{" "}
              <code className="font-mono">--lan</code>.
            </>
          ) : (
            `Devices can only be added on the computer that runs ${PRODUCT_NAME}.`
          )}
        </p>
      )}
    </section>
  );
}
