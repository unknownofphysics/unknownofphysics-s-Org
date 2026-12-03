import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { BarChart3, TrendingUp } from 'lucide-react';
import { safeJsonParse } from '../../lib/catalogSync';

interface CourseBarInput {
  courseId: string;
  title: string;
  percentage: number;
  completedCount: number;
  totalLessons: number;
}

interface StudentLearningAnalyticsChartProps {
  userId: string;
  courseProgressItems: CourseBarInput[];
}

interface TooltipState {
  x: number;
  y: number;
  title: string;
  detail: string;
}

export default function StudentLearningAnalyticsChart({
  userId,
  courseProgressItems,
}: StudentLearningAnalyticsChartProps) {
  const barSvgRef = useRef<SVGSVGElement | null>(null);
  const lineSvgRef = useRef<SVGSVGElement | null>(null);
  const [barTooltip, setBarTooltip] = useState<TooltipState | null>(null);
  const [lineTooltip, setLineTooltip] = useState<TooltipState | null>(null);

  // Build 7-day learning momentum series from Study Room logs & course lesson completions
  const weeklyActivity = useMemo(() => {
    const logs = safeJsonParse<Array<{ date?: string; minutes?: number; lessons?: number }>>(
      localStorage.getItem(`study_room_logs_${userId}`),
      []
    );
    const totalCompleted = courseProgressItems.reduce((acc, c) => acc + c.completedCount, 0);

    const days: Array<{ label: string; score: number; minutes: number }> = [];
    const dayNames = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'];

    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const isoKey = d.toISOString().slice(0, 10);
      const dayLog = logs.filter((l) => String(l.date || '').slice(0, 10) === isoKey);
      const studyMinutes = dayLog.reduce((sum, l) => sum + Number(l.minutes || 0), 0);
      const baselineFromProgress =
        i === 0 ? Math.min(45, totalCompleted * 4) : Math.max(0, Math.round((totalCompleted * (7 - i)) / 8));
      const score = Math.min(100, Math.max(studyMinutes > 0 ? 15 : 0, Math.round(studyMinutes / 2) + baselineFromProgress));
      days.push({
        label: dayNames[d.getDay()],
        score,
        minutes: studyMinutes,
      });
    }
    return days;
  }, [userId, courseProgressItems]);

  const barData = useMemo(() => {
    return courseProgressItems.slice(0, 6).map((item) => ({
      ...item,
      shortTitle: item.title.length > 16 ? `${item.title.slice(0, 15)}…` : item.title,
    }));
  }, [courseProgressItems]);

  // D3 Course Completion Comparison Bar Chart
  useEffect(() => {
    const svgEl = barSvgRef.current;
    if (!svgEl) return;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const width = 520;
    const height = 240;
    const margin = { top: 18, right: 16, bottom: 48, left: 40 };
    const innerW = width - margin.left - margin.right;
    const innerH = height - margin.top - margin.bottom;

    const g = svg
      .append('g')
      .attr('transform', `translate(${margin.left},${margin.top})`);

    if (barData.length === 0) {
      g.append('text')
        .attr('x', innerW / 2)
        .attr('y', innerH / 2)
        .attr('text-anchor', 'middle')
        .attr('fill', '#94a3b8')
        .style('font-size', '12px')
        .style('font-weight', '600')
        .text('কোর্সে এনরোল করলে প্রগ্রেস চার্ট দেখা যাবে');
      return;
    }

    const x = d3
      .scaleBand<string>()
      .domain(barData.map((d) => d.courseId))
      .range([0, innerW])
      .padding(0.32);

    const y = d3.scaleLinear().domain([0, 100]).range([innerH, 0]);

    // Horizontal grid lines
    g.append('g')
      .selectAll('line')
      .data([0, 25, 50, 75, 100])
      .join('line')
      .attr('x1', 0)
      .attr('x2', innerW)
      .attr('y1', (d) => y(d))
      .attr('y2', (d) => y(d))
      .attr('stroke', 'currentColor')
      .attr('stroke-opacity', 0.1)
      .attr('stroke-dasharray', '3,3');

    // Y labels
    g.append('g')
      .selectAll('text')
      .data([0, 50, 100])
      .join('text')
      .attr('x', -8)
      .attr('y', (d) => y(d) + 4)
      .attr('text-anchor', 'end')
      .attr('fill', '#94a3b8')
      .style('font-size', '10px')
      .style('font-weight', '700')
      .text((d) => `${d}%`);

    // Gradient def
    const defs = svg.append('defs');
    const grad = defs
      .append('linearGradient')
      .attr('id', 'uopBarGrad')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%');
    grad.append('stop').attr('offset', '0%').attr('stop-color', '#3b82f6');
    grad.append('stop').attr('offset', '100%').attr('stop-color', '#6366f1');

    type BarDatum = (typeof barData)[number];

    // Bars
    g.selectAll<SVGRectElement, BarDatum>('rect')
      .data(barData)
      .enter()
      .append('rect')
      .attr('x', (d: BarDatum) => x(d.courseId) || 0)
      .attr('y', (d: BarDatum) => y(Math.max(4, d.percentage)))
      .attr('width', x.bandwidth())
      .attr('height', (d: BarDatum) => Math.max(4, innerH - y(Math.max(4, d.percentage))))
      .attr('rx', 6)
      .attr('fill', (d: BarDatum) => (d.percentage >= 100 ? '#10b981' : 'url(#uopBarGrad)'))
      .style('cursor', 'pointer')
      .on('mouseenter', (_event: MouseEvent, d: BarDatum) => {
        const bx = (x(d.courseId) || 0) + x.bandwidth() / 2 + margin.left;
        const by = y(Math.max(4, d.percentage)) + margin.top;
        setBarTooltip({
          x: bx,
          y: by,
          title: d.title,
          detail: `${d.percentage}% (${d.completedCount}/${d.totalLessons} ক্লাস)`,
        });
      })
      .on('mouseleave', () => setBarTooltip(null));

    // X labels
    g.append('g')
      .attr('transform', `translate(0,${innerH + 18})`)
      .selectAll<SVGTextElement, BarDatum>('text')
      .data(barData)
      .enter()
      .append('text')
      .attr('x', (d: BarDatum) => (x(d.courseId) || 0) + x.bandwidth() / 2)
      .attr('text-anchor', 'middle')
      .attr('fill', '#94a3b8')
      .style('font-size', '10px')
      .style('font-weight', '700')
      .text((d: BarDatum) => d.shortTitle);
  }, [barData]);

  // D3 Weekly Study Activity Trend Line/Area Chart
  useEffect(() => {
    const svgEl = lineSvgRef.current;
    if (!svgEl) return;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const width = 520;
    const height = 240;
    const margin = { top: 18, right: 20, bottom: 42, left: 38 };
    const innerW = width - margin.left - margin.right;
    const innerH = height - margin.top - margin.bottom;

    const g = svg
      .append('g')
      .attr('transform', `translate(${margin.left},${margin.top})`);

    const x = d3
      .scalePoint<number>()
      .domain(weeklyActivity.map((_, i) => i))
      .range([0, innerW])
      .padding(0.25);

    const y = d3.scaleLinear().domain([0, 100]).range([innerH, 0]);

    // Grid
    g.append('g')
      .selectAll('line')
      .data([0, 25, 50, 75, 100])
      .enter()
      .append('line')
      .attr('x1', 0)
      .attr('x2', innerW)
      .attr('y1', (d: number) => y(d))
      .attr('y2', (d: number) => y(d))
      .attr('stroke', 'currentColor')
      .attr('stroke-opacity', 0.1)
      .attr('stroke-dasharray', '3,3');

    const defs = svg.append('defs');
    const areaGrad = defs
      .append('linearGradient')
      .attr('id', 'uopAreaGrad')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%');
    areaGrad.append('stop').attr('offset', '0%').attr('stop-color', '#10b981').attr('stop-opacity', 0.35);
    areaGrad.append('stop').attr('offset', '100%').attr('stop-color', '#10b981').attr('stop-opacity', 0.02);

    type ActivityDatum = (typeof weeklyActivity)[number];

    const areaGen = d3
      .area<ActivityDatum>()
      .x((_, i) => x(i) || 0)
      .y0(innerH)
      .y1((d) => y(d.score))
      .curve(d3.curveMonotoneX);

    const lineGen = d3
      .line<ActivityDatum>()
      .x((_, i) => x(i) || 0)
      .y((d) => y(d.score))
      .curve(d3.curveMonotoneX);

    g.append('path')
      .datum(weeklyActivity)
      .attr('fill', 'url(#uopAreaGrad)')
      .attr('d', areaGen);

    g.append('path')
      .datum(weeklyActivity)
      .attr('fill', 'none')
      .attr('stroke', '#10b981')
      .attr('stroke-width', 2.75)
      .attr('d', lineGen);

    g.selectAll<SVGCircleElement, ActivityDatum>('circle')
      .data(weeklyActivity)
      .enter()
      .append('circle')
      .attr('cx', (_, i) => x(i) || 0)
      .attr('cy', (d: ActivityDatum) => y(d.score))
      .attr('r', 4.5)
      .attr('fill', '#10b981')
      .attr('stroke', '#ffffff')
      .attr('stroke-width', 2)
      .style('cursor', 'pointer')
      .on('mouseenter', (_event: MouseEvent, d: ActivityDatum) => {
        const idx = weeklyActivity.indexOf(d);
        setLineTooltip({
          x: (x(idx) || 0) + margin.left,
          y: y(d.score) + margin.top,
          title: `${d.label} বার`,
          detail: `অ্যাক্টিভিটি স্কোর: ${d.score} · স্টাডি: ${d.minutes} মিনিট`,
        });
      })
      .on('mouseleave', () => setLineTooltip(null));

    g.append('g')
      .attr('transform', `translate(0,${innerH + 18})`)
      .selectAll<SVGTextElement, ActivityDatum>('text')
      .data(weeklyActivity)
      .enter()
      .append('text')
      .attr('x', (_, i) => x(i) || 0)
      .attr('text-anchor', 'middle')
      .attr('fill', '#94a3b8')
      .style('font-size', '11px')
      .style('font-weight', '700')
      .text((d: ActivityDatum) => d.label);
  }, [weeklyActivity]);

  return (
    <section className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
      {/* Chart 1: Subject/Course Completion D3 Bar Chart */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm relative">
        <div className="flex items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              কোর্স ভিত্তিক অগ্রগতি (Completion Analytics)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              প্রতিটি কোর্সে সম্পন্ন হওয়া ক্লাসের তুলনামূলক শতাংশ
            </p>
          </div>
        </div>

        <div className="relative w-full text-slate-400">
          <svg
            ref={barSvgRef}
            viewBox="0 0 520 240"
            className="w-full h-auto block select-none"
            role="img"
            aria-label="Course completion analytics chart"
          />
          {barTooltip && (
            <div
              style={{
                left: `${Math.min(78, Math.max(18, (barTooltip.x / 520) * 100))}%`,
                top: `${Math.max(8, (barTooltip.y / 240) * 100 - 12)}%`,
              }}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-full bg-slate-900 text-white px-3 py-1.5 rounded-xl text-[11px] shadow-lg whitespace-nowrap z-10"
            >
              <p className="font-bold">{barTooltip.title}</p>
              <p className="text-blue-300 font-extrabold tabular-nums">{barTooltip.detail}</p>
            </div>
          )}
        </div>
      </div>

      {/* Chart 2: Weekly Study Activity D3 Area Chart */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm relative">
        <div className="flex items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              সাপ্তাহিক স্টাডি অ্যাক্টিভিটি (Weekly Trend)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              গত ৭ দিনের ধারাবাহিক ক্লাস ও স্টাডি রুম পারফরম্যান্স
            </p>
          </div>
        </div>

        <div className="relative w-full text-slate-400">
          <svg
            ref={lineSvgRef}
            viewBox="0 0 520 240"
            className="w-full h-auto block select-none"
            role="img"
            aria-label="Weekly learning activity trend chart"
          />
          {lineTooltip && (
            <div
              style={{
                left: `${Math.min(78, Math.max(18, (lineTooltip.x / 520) * 100))}%`,
                top: `${Math.max(8, (lineTooltip.y / 240) * 100 - 12)}%`,
              }}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-full bg-slate-900 text-white px-3 py-1.5 rounded-xl text-[11px] shadow-lg whitespace-nowrap z-10"
            >
              <p className="font-bold">{lineTooltip.title}</p>
              <p className="text-emerald-300 font-extrabold tabular-nums">{lineTooltip.detail}</p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
