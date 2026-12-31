import { buildMonotonePath, sampleEvenPoints } from "@workspace/shared/insight";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { PRIMARY_SERIES_COLOR } from "@/components/common/chart-colors";
import {
	SIGNUP_CURVE_STEPS,
	type SignupCurveData,
	sampleSignupPoints,
} from "@/components/common/signup-points";
import { TipProvider, useTip } from "@/components/insight/tooltip";

const WIDTH = 320;
const HEIGHT = 130;
const TOP = 16;
const RIGHT = 74;
const LEFT = 5;
const BOTTOM = 4;
const PLOT_WIDTH = WIDTH - LEFT - RIGHT;
const LABEL_HEIGHT = 16;
const LABEL_ROOM = 32;

type Point = { x: number; y: number };

function PointTips({
	curve,
	points,
}: Readonly<{ curve: SignupCurveData; points: readonly Point[] }>) {
	const tip = useTip();
	const [start, end] = [curve.points[0]?.at ?? 0, curve.points.at(-1)?.at ?? 0];
	return points.map(({ x, y }, index) => {
		const from = points[index - 1]?.x ?? x;
		const isForecast = x > curve.progress;
		const date = formatOsloDate(start + (end - start) * x, DATE_PATTERNS.shortDate);
		return (
			<rect
				key={x}
				x={LEFT + from * PLOT_WIDTH}
				y={0}
				width={(x - from) * PLOT_WIDTH}
				height={HEIGHT}
				fill="transparent"
				{...tip(`${date}: ${isForecast ? "trolig " : ""}${Math.round(y)} påmeldt`)}
				tabIndex={-1}
			/>
		);
	});
}

export function SignupCurve({ curve }: Readonly<{ curve: SignupCurveData }>) {
	const { limit, registered, progress, projected } = curve;
	const top = Math.max(1, limit, registered, projected ?? 0);
	const x = (share: number) => LEFT + share * PLOT_WIDTH;
	const y = (count: number) => HEIGHT - BOTTOM - (count / top) * (HEIGHT - TOP - BOTTOM);
	const buildPath = (points: readonly Point[]) =>
		buildMonotonePath(points.map((point) => ({ x: x(point.x), y: y(point.y) })));
	const observed = sampleSignupPoints(curve);
	const forecast =
		projected === null
			? []
			: sampleEvenPoints(
					curve.points.flatMap((point) =>
						point.projected === null ? [] : [{ x: point.progress, y: point.projected }],
					),
					progress,
					1,
					SIGNUP_CURVE_STEPS,
				);
	const observedPath = buildPath(observed);
	const current = { x: x(progress), y: y(registered) };
	const isEarly = current.x < LABEL_ROOM;
	const hasDropped = observed.some((point) => point.y > registered);
	const countY = hasDropped ? Math.min(current.y + 20, y(0) - 6) : current.y - 8;
	const labelX = WIDTH - RIGHT + 8;
	const forecastY =
		projected === null ? 0 : Math.max(y(projected) + 4, y(limit) + 4 + LABEL_HEIGHT);
	return (
		<TipProvider>
			<svg
				viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
				width="100%"
				role="img"
				aria-label="Påmeldte over tid"
				className="block overflow-visible tabular-nums"
			>
				<line
					x1={LEFT}
					x2={x(1)}
					y1={y(limit)}
					y2={y(limit)}
					stroke="var(--muted-foreground)"
					strokeOpacity="0.5"
				/>
				<text x={labelX} y={y(limit) + 4} className="fill-muted-foreground text-xs">
					{limit} plasser
				</text>
				<line x1={LEFT} x2={x(1)} y1={y(0)} y2={y(0)} stroke="var(--border)" />
				<path
					d={`${observedPath}L${current.x},${y(0)}L${LEFT},${y(0)}Z`}
					fill={PRIMARY_SERIES_COLOR}
					opacity="0.12"
				/>
				<path
					d={observedPath}
					fill="none"
					stroke={PRIMARY_SERIES_COLOR}
					strokeWidth="2.25"
					strokeLinecap="round"
				/>
				{projected !== null && (
					<>
						<path
							d={buildPath(forecast)}
							fill="none"
							stroke={PRIMARY_SERIES_COLOR}
							strokeWidth="2.25"
							strokeDasharray="1 5"
							strokeLinecap="round"
						/>
						<circle
							cx={x(1)}
							cy={y(projected)}
							r="4"
							fill="var(--background)"
							stroke={PRIMARY_SERIES_COLOR}
							strokeWidth="2"
						/>
						<text x={labelX} y={forecastY} className="fill-foreground text-xs">
							Trolig {projected}
						</text>
					</>
				)}
				<circle cx={current.x} cy={current.y} r="4" fill={PRIMARY_SERIES_COLOR} />
				<text
					x={isEarly ? LEFT : current.x - 8}
					y={countY}
					textAnchor={isEarly ? "start" : "end"}
					className="fill-foreground text-sm font-semibold"
				>
					{registered}
				</text>
				<PointTips curve={curve} points={[...observed, ...forecast.slice(1)]} />
			</svg>
		</TipProvider>
	);
}
