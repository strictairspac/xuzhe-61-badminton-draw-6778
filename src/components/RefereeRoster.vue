<script setup lang="ts">
import { computed, ref } from 'vue'
import { time } from '../domain/analysis'
import { qualifiedReferees, refereeName } from '../domain/referees'
import { rowTime } from '../core/workspace'
import { useWorkspace, workspace } from '../store'
import type { ShiftAssignment } from '../core/types'

const app = useWorkspace()
const seat = ref<'甲席' | '乙席'>('甲席')
const baseRevision = computed(() => app.state.roster?.revision ?? 0)
const error = ref('')
const message = ref('')
const swapping = ref('')
const swapTo = ref('')

const roster = computed(() => app.state.roster)
const shifts = computed(() => roster.value?.shifts ?? [])

function refresh(result: string, success: string) {
  error.value = result
  message.value = result ? '' : success
}

function check(shift: ShiftAssignment) {
  const result = workspace.checkIn(shift.shiftId, shift.refereeId)
  refresh(result, `${shift.label}签到已记录。`)
}

function retryOld(shiftId: string) {
  const retired = roster.value?.superseded.find(item => item.shiftId === shiftId)
  const result = workspace.checkIn(shiftId, retired?.refereeId ?? '')
  error.value = ''
  message.value = result
}

function startSwap(shift: ShiftAssignment) {
  swapping.value = shift.shiftId
  swapTo.value = qualifiedReferees().find(referee => referee.id !== shift.refereeId)?.id ?? ''
  error.value = ''
  message.value = ''
}

function confirmSwap(shift: ShiftAssignment) {
  const result = workspace.swap(shift.shiftId, swapTo.value, seat.value, baseRevision.value)
  if (result) error.value = result
  else { message.value = `${shift.label}已换班，新班次待签到。`; swapping.value = '' }
}
</script>

<template>
  <div v-if="roster" class="result-stack">
    <section class="panel">
      <div class="referee-head">
        <h2>已提交排班（第 {{ roster.revision }} 版）</h2>
        <StatusPill tone="good">{{ roster.seat }} · {{ rowTime(roster.publishedAt) }}</StatusPill>
      </div>
      <p class="referee-hint">焦点场：{{ roster.shifts.filter(shift => shift.focus).map(shift => shift.label).join('、') || '未标注' }}（{{ roster.focusClub }}）。只采用先写入的一份，后到的席位须加载最新版再操作。</p>
      <table class="referee-table" aria-label="已提交主裁排班">
        <thead><tr><th scope="col">场次</th><th scope="col">场地</th><th scope="col">开场</th><th scope="col">对阵</th><th scope="col">主裁</th><th scope="col">签到</th><th scope="col">操作</th></tr></thead>
        <tbody>
          <tr v-for="shift in shifts" :key="shift.shiftId">
            <th scope="row">{{ shift.label }}<small v-if="shift.focus">焦点</small></th>
            <td>{{ shift.court }} 号场</td>
            <td>{{ time(shift.start) }}</td>
            <td class="teams">{{ shift.teams.map(team => team.name).join(' / ') }}<small v-if="shift.tradeoff">{{ shift.note }}</small></td>
            <td>{{ refereeName(shift.refereeId) }}</td>
            <td><StatusPill :tone="shift.checkedInAt ? 'good' : 'neutral'">{{ shift.checkedInAt ? shift.checkedInAt.slice(11, 16) + ' 已签到' : '未签到' }}</StatusPill></td>
            <td class="referee-actions">
              <AppButton class="small-button" :disabled="app.state.role !== 'reviewer' || Boolean(shift.checkedInAt)" @click="check(shift)">签到</AppButton>
              <AppButton class="small-button" :disabled="app.state.role !== 'reviewer'" @click="startSwap(shift)">换班</AppButton>
            </td>
          </tr>
        </tbody>
      </table>
      <div v-if="swapping" class="swap-row">
        <label class="field"><span>换班席位</span><select v-model="seat"><option>甲席</option><option>乙席</option></select></label>
        <label class="field"><span>接班主裁</span>
          <select v-model="swapTo">
            <option v-for="referee in qualifiedReferees()" :key="referee.id" :value="referee.id">{{ referee.name }}（{{ referee.club }}）</option>
          </select>
        </label>
        <AppButton primary @click="confirmSwap(shifts.find(shift => shift.shiftId === swapping)!)">确认换班</AppButton>
        <AppButton @click="swapping = ''">取消</AppButton>
      </div>
      <p v-if="message" class="feedback">{{ message }}</p>
      <p v-if="error" class="feedback" role="alert">{{ error }}</p>
      <p v-if="!roster.tradeoffs.length" class="muted">每场都兼顾焦点场与避开自家球队。</p>
      <ul v-else class="tradeoffs"><li v-for="note in roster.tradeoffs" :key="note">{{ note }}</li></ul>
    </section>

    <section v-if="roster.superseded.length" class="panel">
      <h2>旧班次与签到记录</h2>
      <p class="referee-hint">换班后旧班次作废。旧班次重试签到不会记入，也不会覆盖接班人的签到。</p>
      <ul class="superseded-list">
        <li v-for="item in roster.superseded" :key="item.shiftId">
          <div>
            <strong>{{ item.label }} · {{ refereeName(item.refereeId) }}</strong>
            <small>换出 {{ rowTime(item.replacedAt) }}{{ item.checkedInAt ? ' · 换前已签到 ' + item.checkedInAt.slice(11, 16) : '' }}</small>
          </div>
          <div class="actions">
            <StatusPill :tone="item.retryCount ? 'warn' : 'neutral'">{{ item.retryCount ? '旧签到已退回 ' + item.retryCount + ' 次' : '已作废' }}</StatusPill>
            <AppButton class="small-button" :disabled="app.state.role !== 'reviewer'" @click="retryOld(item.shiftId)">重试旧签到</AppButton>
          </div>
        </li>
      </ul>
    </section>
  </div>
</template>
