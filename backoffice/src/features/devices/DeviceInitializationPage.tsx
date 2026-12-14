import { ArrowLeft, CheckCircle2, Cpu, Info, Loader2, ShieldAlert, Zap } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { ApiClientError, PERMISSIONS } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Detail } from '../../components/ui/Field.js';
import { en } from '../../i18n/en.js';
import { useDevice, useInitializeDevice } from '../organisation/api.js';
import { useToast } from '../../components/ui/feedback.js';
import { ReceiptCountersPanel } from './ReceiptCountersPanel.js';

function rraDetails(error: unknown): {
  code?: string;
  rraResultCd?: string;
  rraResultMsg?: string;
} {
  if (!(error instanceof ApiClientError)) return {};
  const details = (error.details ?? {}) as { rraResultCd?: string; rraResultMsg?: string };
  return { code: error.code, rraResultCd: details.rraResultCd, rraResultMsg: details.rraResultMsg };
}

/** Runs /initializer/selectInitInfo for one device and shows what RRA returned. */
export function DeviceInitializationPage() {
  const deviceId = useParams().deviceId ?? '';
  const device = useDevice(deviceId);
  const initialize = useInitializeDevice(deviceId);
  const toast = useToast();
  const canManage = usePermission(PERMISSIONS.SETTINGS_MANAGE);

  if (device.isLoading) return <LoadingState />;
  if (device.isError || !device.data)
    return (
      <ErrorState
        message={device.error?.message ?? en.common.error}
        onRetry={() => void device.refetch()}
      />
    );
  const d = device.data;
  const failure = initialize.error ? rraDetails(initialize.error) : null;

  return (
    <Can
      permission={[PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW]}
      fallback={<ErrorState message={en.common.forbidden} />}
    >
      <div className="space-y-6">
        <Link
          to={`/settings/companies/${d.companyId}`}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600 hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden /> {en.init.backToBranches}
        </Link>

        <PageHeader
          icon={<Cpu className="h-8 w-8" />}
          title={en.init.title}
          description={en.init.intro}
        />

        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="space-y-5 p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900">{en.init.identity}</h2>
              <Badge tone={d.initialized ? 'green' : 'amber'}>
                {d.initialized ? en.devices.initialized : en.devices.notInitialized}
              </Badge>
            </div>
            <dl className="grid gap-4 sm:grid-cols-2">
              <Detail label={en.org.fields.tin} value={d.tin} mono />
              <Detail label={en.branches.fields.bhfId} value={d.bhfId} mono />
              <Detail label={en.devices.fields.deviceSerial} value={d.deviceSerial} mono />
              <Detail
                label={en.devices.fields.environment}
                value={en.devices.environments[d.environment]}
              />
              <Detail label={en.org.columns.company} value={d.companyName} />
              <Detail label={en.branches.columns.branch} value={d.branchName} />
              <div className="sm:col-span-2">
                <Detail label={en.devices.fields.vsdcBaseUrl} value={d.vsdcBaseUrl} mono />
              </div>
            </dl>
          </Card>

          {d.initialized ? (
            <Card className="space-y-5 p-5">
              <p
                role="status"
                className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />{' '}
                {initialize.isSuccess ? en.init.success : en.init.alreadyDone}
              </p>
              <h2 className="text-base font-semibold text-slate-900">{en.init.result}</h2>
              <dl className="grid gap-4 sm:grid-cols-2">
                <Detail label={en.init.fields.sdcId} value={d.sdcId} mono />
                <Detail label={en.init.fields.mrcNo} value={d.mrcNo} mono />
                <Detail label={en.init.fields.dvcId} value={d.dvcId} mono />
                <Detail
                  label={en.init.fields.initializedAt}
                  value={d.initializedAt ? new Date(d.initializedAt).toLocaleString() : null}
                />
                <Detail label={en.init.fields.lastSaleInvcNo} value={d.lastSaleInvcNo} />
                <Detail label={en.init.fields.lastSaleRcptNo} value={d.lastSaleRcptNo} />
                <Detail label={en.offlineWatch.lastContact} value={d.lastRraContactAt ? new Date(d.lastRraContactAt).toLocaleString() : en.offlineWatch.never} />
                <Detail label={en.init.fields.lastPchsInvcNo} value={d.lastPchsInvcNo} />
              </dl>
            </Card>
          ) : (
            <Card className="space-y-5 p-5">
              <ul className="space-y-2.5">
                {en.init.steps.map((step) => (
                  <li key={step} className="flex items-start gap-2.5 text-sm text-slate-700">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden /> {step}
                  </li>
                ))}
              </ul>

              {failure && (
                <div
                  role="alert"
                  className="space-y-1.5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
                >
                  <p className="flex items-center gap-2 font-semibold">
                    <ShieldAlert className="h-4 w-4" aria-hidden /> {en.init.failed}
                    {failure.rraResultCd && (
                      <Badge tone="slate">{en.init.rraCode(failure.rraResultCd)}</Badge>
                    )}
                  </p>
                  <p>{initialize.error?.message}</p>
                  {failure.code && en.init.guidance[failure.code] && (
                    <p className="text-red-700">{en.init.guidance[failure.code]}</p>
                  )}
                </div>
              )}

              {canManage ? (
                <Button
                  size="lg"
                  className="w-full"
                  disabled={initialize.isPending}
                  icon={
                    initialize.isPending ? (
                      <Loader2 className="h-5 w-5 animate-spin" />
                    ) : (
                      <Zap className="h-5 w-5" />
                    )
                  }
                  onClick={() =>
                    initialize.mutate(undefined, {
                      onSuccess: () => toast.success(en.init.success),
                    })
                  }
                >
                  {initialize.isPending ? en.init.running : en.init.button}
                </Button>
              ) : (
                <p className="text-sm text-slate-500">{en.common.readOnly}</p>
              )}
            </Card>
          )}
        </div>
        {d.initializedAt && <ReceiptCountersPanel deviceId={d.id} />}
      </div>
    </Can>
  );
}
