<script lang="ts">
  const uid = $props.id()
</script>

<!-- A quiet end to the reading surface. Decorative only; no image request,
     animation, location inference or content hidden behind the landscape. -->
<div class="thread-landscape" aria-hidden="true">
  <svg viewBox="0 0 640 112" preserveAspectRatio="none" focusable="false">
    <defs>
      <pattern id={'thread-dither-' + uid} width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".7" fill="currentColor"/></pattern>
      <linearGradient id={'thread-fade-' + uid} x2="0" y2="1"><stop stop-color="white"/><stop offset=".45" stop-color="white" stop-opacity=".8"/><stop offset="1" stop-color="black"/></linearGradient>
      <mask id={'thread-horizon-' + uid}><rect width="640" height="112" fill={'url(#thread-fade-' + uid + ')'}/></mask>
    </defs>
    <g mask={'url(#thread-horizon-' + uid + ')'} fill={'url(#thread-dither-' + uid + ')'}>
      <path opacity=".64" d="M0 80 42 70 69 77 116 46 148 57 207 16 244 46 274 30 313 61 366 44 422 72 478 40 526 60 570 50 640 80V112H0Z"/>
      <path d="m0 104 72-12 35 8 70-21 64 10 52-24 58 24 64-12 42 13 46-8 80 21 57-9v18H0Z"/>
    </g>
  </svg>
</div>
