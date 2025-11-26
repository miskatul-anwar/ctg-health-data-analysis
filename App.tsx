import React, { useState, useRef } from 'react';
import FileUpload from './components/FileUpload';
import DataTable from './components/DataTable';
import StatsCard from './components/StatsCard';
import { CSVRow, ProcessedRow, ProcessingStatus, ProcessingStats } from './types';
import { processRowWithGemini } from './services/gemini';
import { exportToCSV } from './utils/csvHelper';
import { Play, Download, Trash2, StopCircle, Info } from 'lucide-react';

// Configuration
const BATCH_SIZE_UPDATE = 5; // Update React state every X rows to reduce re-renders
const CONCURRENCY = 1; // Number of simultaneous requests (Keep low to avoid rate limits)
const DELAY_BETWEEN_ROWS = 500; // ms

function App() {
  const [data, setData] = useState<ProcessedRow[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [shouldStop, setShouldStop] = useState(false);
  
  // Refs for performance and loop control
  const stopRef = useRef(false);
  const dataRef = useRef<ProcessedRow[]>([]); // Mutable reference to avoid closure staleness and O(N) ops in loop

  // Stats calculation (memoized by render cycle effectively)
  const stats: ProcessingStats = {
    total: data.length,
    processed: data.filter(r => r._status === ProcessingStatus.COMPLETED || r._status === ProcessingStatus.FAILED).length,
    successful: data.filter(r => r._status === ProcessingStatus.COMPLETED).length,
    failed: data.filter(r => r._status === ProcessingStatus.FAILED).length,
  };

  const handleDataLoaded = (rawData: CSVRow[]) => {
    const formattedData: ProcessedRow[] = rawData.map(row => ({
      ...row,
      _status: ProcessingStatus.IDLE
    }));
    // Reset everything
    dataRef.current = formattedData;
    setData(formattedData);
    setShouldStop(false);
    stopRef.current = false;
  };

  const handleReset = () => {
    dataRef.current = [];
    setData([]);
    setIsProcessing(false);
    setShouldStop(false);
    stopRef.current = false;
  };

  const toggleProcessing = () => {
    if (isProcessing) {
      setShouldStop(true);
      stopRef.current = true;
    } else {
      setShouldStop(false);
      stopRef.current = false;
      startProcessing();
    }
  };

  const startProcessing = async () => {
    if (dataRef.current.length === 0) return;
    
    setIsProcessing(true);
    let processedCountInBatch = 0;

    // We loop through the dataRef directly to find pending items
    // This allows us to resume correctly even if state hasn't fully propagated in a weird edge case,
    // though primarily we rely on the mutable ref for the source of truth during the loop.
    
    // Create an index list of pending items
    const pendingIndices = dataRef.current
      .map((row, index) => (row._status === ProcessingStatus.IDLE || row._status === ProcessingStatus.PENDING ? index : -1))
      .filter(i => i !== -1);

    if (pendingIndices.length === 0) {
      setIsProcessing(false);
      return;
    }

    for (let i = 0; i < pendingIndices.length; i++) {
      if (stopRef.current) break;
      
      const rowIndex = pendingIndices[i];
      
      // Update status to PROCESSING in Ref
      dataRef.current[rowIndex] = { ...dataRef.current[rowIndex], _status: ProcessingStatus.PROCESSING };
      
      // Force update UI immediately for the "Processing" spinner? 
      // For large datasets, we might skip this to save renders, but user feedback is important.
      // We'll rely on the batch update for completion, but maybe update start every few rows too.
      if (i % BATCH_SIZE_UPDATE === 0) {
         setData([...dataRef.current]);
      }

      try {
        const rowToProcess = dataRef.current[rowIndex];
        const result = await processRowWithGemini(rowToProcess);

        // Update Ref with results
        dataRef.current[rowIndex] = {
          ...dataRef.current[rowIndex], // Keep original
          ...result.corrected, // Apply spelling corrections
          "Enriched Division": result.enriched.Division,
          "Enriched District": result.enriched.District,
          "Enriched City Corp": result.enriched.CityCorporation,
          "Enriched Sub-district": result.enriched.SubDistrict,
          "Enriched Ward/Union": result.enriched.WardUnion,
          _status: ProcessingStatus.COMPLETED,
          _error: undefined
        };

      } catch (error: any) {
        console.error(`Error processing row ${rowIndex}:`, error);
        dataRef.current[rowIndex] = { 
          ...dataRef.current[rowIndex], 
          _status: ProcessingStatus.FAILED,
          _error: error.message || "Unknown error" 
        };
      }

      processedCountInBatch++;

      // Update State periodically
      if (processedCountInBatch % BATCH_SIZE_UPDATE === 0 || i === pendingIndices.length - 1) {
        setData([...dataRef.current]);
      }

      // Delay to respect rate limits
      await new Promise(resolve => setTimeout(resolve, DELAY_BETWEEN_ROWS));
    }

    // Final update
    setData([...dataRef.current]);
    setIsProcessing(false);
    stopRef.current = false;
    setShouldStop(false);
  };

  const handleExport = () => {
    if (data.length === 0) return;
    exportToCSV(data, `enriched_health_data_${new Date().toISOString().slice(0, 10)}.csv`);
  };

  return (
    <div className="min-h-screen flex flex-col bg-gray-50">
      {/* Header */}
      <header className="bg-white border-b border-gray-200 shadow-sm sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="bg-indigo-600 rounded-lg p-1.5">
              <Info className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-xl font-bold text-gray-900 tracking-tight">Chittagong Data Enricher</h1>
          </div>
          <div className="flex items-center gap-3">
             <div className="text-xs text-gray-500 bg-gray-100 px-3 py-1 rounded-full hidden md:block">
                Powered by Gemini 2.5 Flash & Google Search
             </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col overflow-hidden">
        
        {data.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center max-w-2xl mx-auto w-full">
            <div className="text-center mb-8">
              <h2 className="text-3xl font-bold text-gray-900 mb-4">Upload your dataset</h2>
              <p className="text-gray-600">
                Upload a CSV file containing Chittagong health records. We'll fix spelling mistakes and find administrative boundaries (Division, District, Ward/Union) for you.
              </p>
            </div>
            <div className="w-full">
              <FileUpload onDataLoaded={handleDataLoaded} />
            </div>
            <div className="mt-8 text-sm text-gray-400">
               Optimized for large datasets (50k+ rows)
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col h-full overflow-hidden">
            <StatsCard stats={stats} />

            {/* Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-4 mb-4 flex-shrink-0">
              <div className="flex items-center gap-2">
                <button
                  onClick={toggleProcessing}
                  disabled={stats.processed === stats.total && !isProcessing}
                  className={`flex items-center gap-2 px-4 py-2 rounded-md font-medium text-white transition-colors shadow-sm ${
                    isProcessing
                      ? 'bg-amber-500 hover:bg-amber-600'
                      : stats.processed === stats.total 
                        ? 'bg-gray-400 cursor-not-allowed'
                        : 'bg-indigo-600 hover:bg-indigo-700'
                  }`}
                >
                  {isProcessing ? (
                    <>
                      <StopCircle className="w-4 h-4" /> Stop
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4" /> {stats.processed > 0 && stats.processed < stats.total ? 'Resume Processing' : 'Start Processing'}
                    </>
                  )}
                </button>
                
                <button
                  onClick={handleReset}
                  className="flex items-center gap-2 px-4 py-2 rounded-md font-medium text-gray-700 bg-white border border-gray-300 hover:bg-gray-50 transition-colors shadow-sm"
                >
                  <Trash2 className="w-4 h-4" /> Reset
                </button>
              </div>

              <div className="flex items-center gap-2">
                 <div className="text-sm text-gray-500 mr-2">
                    {isProcessing ? 'Processing... Do not close tab' : ''}
                 </div>
                 <button
                    onClick={handleExport}
                    className="flex items-center gap-2 px-4 py-2 rounded-md font-medium text-white bg-green-600 hover:bg-green-700 transition-colors shadow-sm"
                  >
                    <Download className="w-4 h-4" /> Export CSV
                  </button>
              </div>
            </div>

            {/* Data Table Container */}
            <div className="flex-1 min-h-0 bg-white rounded-lg border border-gray-200 shadow-sm overflow-hidden">
              <DataTable data={data} />
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
