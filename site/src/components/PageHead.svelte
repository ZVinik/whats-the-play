<script lang="ts">
  import type { Snippet } from "svelte";
  let { children }: { children: Snippet } = $props();
</script>

<header class="topbar">{@render children()}</header>

<style>
  .topbar {
    display: flex;
    align-items: center;
    min-height: 40px;
  }
</style>
